"""Offline invariants and replay independent of the order generator."""

import math
from collections import defaultdict
from datetime import date

import numpy as np
import pandas as pd
import pytest

from checks204 import match
from data204 import HERE, HOURS, PANEL, SLICE, classify, daily, features, read
from stats204 import load_events
from trade204 import BUDGET, INITIAL, event, execute, guard, limits


def bar(price=1000, v=20000):
    return [price] * 4 + [v, price * v // 10]


def test_slots():
    assert HOURS[5] == "09:35" and HOURS[210] == "14:30"
    assert HOURS[120:122] == ["11:30", "13:01"]
    assert [HOURS[SLICE[i]] for i in (0, 9, 10, 19, 20, 29)] == [
        "14:16",
        "14:25",
        "14:36",
        "14:45",
        "14:46",
        "14:55",
    ]


def test_broken_pair():
    a = [bar() for _ in range(206)]
    a[120] = bar(1001)
    a[121] = bar(998)
    a[122] = bar(1000, 0)
    r = features(np.array([a])).iloc[0]
    assert (r.pairs, r.u, r.d, r.nu, r.nd) == (203, 1, 3, 1, 1)
    assert r.vd == a[121][-1] and r.vu == a[120][-1]
    assert r.amount == sum(b[-1] for b in a[1:])


def test_shift_and_equality():
    t = pd.DataFrame(
        [
            {
                "valid": True,
                "p0": 10,
                "p1": 9,
                "amount": 100,
                "pairs": 170,
                "nd": 20,
                "nu": 19,
                "u": 20,
                "d": 21,
                "vu": 2000,
                "vd": 2100,
            }
        ]
        * 24
    )
    t.loc[20, "vd"] = 2101
    t.loc[22, "vd"] = 2099
    t.loc[23, "amount"] = 100000
    x = classify("510300", t, range(len(t)))
    assert x.signal.tolist() == ["-"] * 20 + ["L", "-", "H", "-"]
    assert x["median"][23] == 100
    t.loc[:2, "amount"] = 0
    assert classify("510300", t, range(len(t))).signal[20] == "-"


def test_fills_and_limits():
    q = [bar()] * 10
    assert execute(q, 150, True, 1000, 1000, 95, 3, False) == (100, 1000000, 5000)
    assert execute(q, 10, True, 999, 1000, 95, 3, False) == (0, 0, 0)
    for buy, p in [(True, 1095), (False, 905)]:
        assert execute([bar(p)] * 10, 10, buy, 1200, 1000, 95, 3, False) == (0, 0, 0)
    assert guard("159915", "2020-08-21") == 95 and guard("159915", "2020-08-24") == 195
    assert limits(
        "510500", ["2022-08-26", "2022-08-29"], {"2022-08-26": (0, 7300)}, {}
    ) == [None, round(7300 / 1.14539)]


def test_partial_dividend_and_terminal():
    ds = ["2022-08-24", "2022-08-25", "2022-08-26"]
    q = [[bar()] * 30 for _ in ds]
    q[1] = [bar(v=2000)] * 30
    q[2] = [bar(v=0)] * 30
    r = event("510500", 0, 1000, ds, q, [1000] * 3, {ds[2]: (2, "2022-08-29")}, "base")
    assert (
        r["lots"] == 100
        and r["failed"] == 90
        and r["split"]
        and r["dist"][0][2] == 1800
    )
    assert r["gross"] == (100000 + 1800 - 1000000) / BUDGET


def test_replay_orders():
    orders = read(HERE / "orders.json.gz")
    ds, _, div = daily()
    t = load_events().set_index(["asset", "date"])
    assert len(t) == sum(map(len, orders["detail"].values())) == 9399
    assert not t.filter(regex="failed|split").any().any()
    for k, items in orders["detail"].items():
        for i, r in items.items():
            i = int(i)
            assert r["lots"] <= r["target"] and r["buy"] + r["fee"] <= BUDGET
            left = r["lots"]
            fees = r["fee"]
            gross = -r["buy"]
            due = []
            for j, n, x, f in r["sales"]:
                assert j > i
                for day in range(i + 1, j + 1):
                    if ds[day] in div[k]:
                        ticks, pay = div[k][ds[day]]
                        due.append([day, pay, left * ticks * 10])
                        gross += left * ticks * 10

                left -= n
                fees += f
                gross += x
                i = j
            assert left == 0 and r["dist"] == due and i == r["end"]
            assert gross / BUDGET == r["gross"] and (gross - fees) / BUDGET == r["net"]
    for row in t.reset_index().itertuples():
        r = orders["detail"][row.asset][str(ds.index(row.date))]
        assert row.net == r["net"] and row.gross == r["gross"]


def test_rebuild_accounts():
    ds, px, _ = daily()
    orders = read(HERE / "orders.json.gz")["detail"]
    t = load_events()
    for key, a in read(HERE / "accounts.json.gz").items():
        k = key[:-1]
        signals = set(t.loc[t.asset.eq(k) & t.signal.eq(key[-1]), "date"])
        cash = peak = INITIAL
        held = mark = blocked = 0
        dd = carry = 0
        due = defaultdict(int)
        settlement = defaultdict(int)
        sales = defaultdict(int)
        rights = defaultdict(int)
        entries = []
        for i, d in enumerate(ds):
            cash += settlement[i]
            held -= sales[i]
            if d in signals and held:
                blocked += 1
            elif d in signals:
                assert cash >= BUDGET
                r = orders[k][str(i)]
                held = r["lots"]
                if held:
                    unit = r["buy"] / held
                    entries.append(d)
                    cash -= r["buy"] + r["fee"]
                    for j, n, amt, fee in r["sales"]:
                        sales[j] += n
                        settlement[j + 1] += amt - fee
                    for j, pay, amt in r["dist"]:
                        rights[j] += amt
                        due[pay] += amt
            cash += due.get(d, 0)
            if d in px[k]:
                mark = px[k][d][1]
            unpaid = sum(v for j, v in rights.items() if j <= i) - sum(
                v for p, v in due.items() if p <= d
            )
            nav = cash + settlement[i + 1] + unpaid + held * 10 * mark
            peak = max(peak, nav)
            dd = min(dd, nav / peak - 1)
            if held:
                carry += (
                    unit
                    * held
                    * (date.fromisoformat(ds[i + 1]) - date.fromisoformat(d)).days
                    * 0.02
                    / 365
                )
            assert a["daily"][i] == [d, cash, settlement[i + 1], unpaid, held, nav]
        assert entries == a["entries"] and blocked == a["summary"]["blocked"]
        assert dd == a["summary"]["drawdown"] and (
            nav - INITIAL - carry
        ) / 100 == pytest.approx(a["summary"]["after"])


def test_controls_and_adjustment():
    ds = daily()[0][:-5]
    t = load_events()
    out = read(HERE / "results.json")
    for key, r in out.items():
        own = t[t.asset.eq(key[:-1])].set_index("date")
        a = own[own.signal.eq(key[-1])].net
        alt = own[own.signal.ne(key[-1]) & own.signal.ne("-")].gross
        peers = (
            t[t.asset.ne(key[:-1])]
            .pivot(index="date", columns="asset", values="gross")
            .mean(axis=1)
        )
        for tag, y in [("A", alt), ("B", peers.reindex(a.index).dropna())]:
            x = a if tag == "A" else a.loc[y.index]
            diff = x.mean() - y.mean()
            u = ((x - x.mean()) / len(x)).reindex(ds, fill_value=0)
            v = ((y - y.mean()) / len(y)).reindex(ds, fill_value=0)
            moving = np.convolve(u - v, np.ones(11))
            assert diff == pytest.approx(r[tag]["diff"])
            assert diff / math.sqrt(moving @ moving / 11) == pytest.approx(r[tag]["t"])
    ranks = sorted(out.values(), key=lambda x: x["p"])
    for i, r in enumerate(ranks):
        assert r["holm"] == min(
            1, max((8 - j) * s["p"] for j, s in enumerate(ranks[: i + 1]))
        )
        assert not r["watch"]


def test_pairs():
    s = pd.read_csv(PANEL, dtype={"asset": str})
    for k, data in read(HERE / "checks.json").items():
        rows = s[s.asset.eq(k)].set_index("date")
        seen = set()
        for h, l in data["pairs"]:
            assert h[:4] == l[:4] and not {h, l} & seen
            seen.update([h, l])
            assert (rows.at[h, "signal"], rows.at[l, "signal"]) == ("H", "L")
            x, y = rows.loc[h], rows.loc[l]
            assert abs(x.p1 / x.p0 - y.p1 / y.p0) <= 0.005 + 1e-12
            for f in [lambda r: (r.d + r.u) / r.p0, lambda r: r.amount / r["median"]]:
                assert max(f(x), f(y)) <= 1.5 * min(f(x), f(y)) + 1e-12
        assert len(seen) == 2 * data["n"]


def test_match_prioritizes_cardinality():
    def table(x):
        return pd.DataFrame({"change": x, "multiple": 1.0, "path": 1.0})

    assert match(table([-0.005, -0.001]), table([-0.005, -0.009])) == [(0, 1), (1, 0)]
