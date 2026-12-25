"""Offline validation of signals, price availability, portfolio and inference."""

from collections import defaultdict
from datetime import date
from fractions import Fraction
from types import SimpleNamespace

import numpy as np
import pandas as pd
import pytest

from data205 import (
    EARLY,
    HERE,
    HOURS,
    PANEL,
    confirm,
    daily,
    pick,
    read,
    segment,
    trade204,
)
from shuffle205 import N, random_down
from stats205 import inputs


def row(k, p0, p1):
    return SimpleNamespace(asset=k, am_valid=True, am_p0=p0, am_p1=p1)


def test_morning_threshold_and_tie():
    # Ties must be insensitive to input order and to anything after 11:30.
    r = [row("3", 2000, 1980), row("2", 1000, 990), row("1", 1000, 1000)]
    assert pick(r)[:2] == ("2", True)
    assert pick(r[:2]) is None
    r[-1].am_p1 = 999
    assert pick(r)[1] is False
    r[-1].am_valid = False
    assert pick(r) is None


def test_precise_and_strict():
    s = 10**11
    r = SimpleNamespace(
        pm_valid=True, pm_p1=100, am_p1=100, pm_vd=s, am_vd=s, pm_vu=s, am_vu=s
    )
    assert confirm(r) == ["W", "N"]
    r.pm_p1 += 1
    r.pm_vu += 1
    assert confirm(r) == ["W", "R", "F", "RF"]
    r.pm_valid = False
    assert not confirm(r)


def test_windows():
    assert [HOURS[j] for j in [5, 120, 121, 126, 135, 136, 145, 210]] == [
        "09:35",
        "11:30",
        "13:01",
        "13:06",
        "13:15",
        "13:16",
        "13:25",
        "14:30",
    ]
    a = np.array([[[p, p, p, p, 1000, p * 100] for p in [1000, 1001] * 46]])
    assert segment(a[:, :91]).iloc[0].valid
    a[0, 1:19, 4] = 0
    assert not segment(a[:, :91]).iloc[0].valid


def test_all_signal_days():
    t = pd.read_csv(PANEL, dtype={"asset": str})
    ds = daily()[0]
    s = read(HERE / "signals.json.gz")
    seen = []
    for d, g in t[t.am_valid & t.date.lt(ds[-5])].groupby("date"):
        ret = {r.asset: Fraction(r.am_p1 - r.am_p0, r.am_p0) for r in g.itertuples()}
        if len(ret) < 3 or min(ret.values()) >= 0:
            continue
        seen.append(d)
        k = min(ret, key=lambda k: (ret[k], k))
        gap = (sum(ret.values()) - len(ret) * ret[k]) / (len(ret) - 1)
        assert (k, ret[k] * 100 <= -1 and gap * 200 >= 1) == (
            s[d]["asset"],
            s[d]["shock"],
        )
        x = next(x for x in g.itertuples() if x.asset == k)
        flags = ["E"]
        if x.pm_valid:
            price = x.pm_p1 > x.pm_p0
            flow = Fraction(x.pm_vd, x.pm_vd + x.pm_vu) < Fraction(
                x.am_vd, x.am_vd + x.am_vu
            )
            flags += ["W"] + {
                (True, True): ["R", "F", "RF"],
                (True, False): ["R"],
                (False, True): ["F"],
                (False, False): ["N"],
            }[(price, flow)]
        assert flags == s[d]["flags"]
    assert seen == list(s)


def test_halt_and_protection():
    d = "2016-01-04"
    i = daily()[0].index(d)
    z = read(HERE / "orders.json.gz")[d]
    raw = read(HERE / "raw_halt.json")
    assert list(z) == ["early"]
    with np.load(EARLY) as tape:
        for k, r in z["early"].items():
            assert r["lots"] <= raw[k]["base"]["lots"]
            assert r["lots"] <= sum(int(v) // 2000 for v in tape[k][i, :6, 4])
            assert raw[k]["late"]["lots"] == 0
    assert z["early"]["159915"]["lots"] == 248 and raw["159915"]["base"]["lots"] == 330
    assert d not in read(HERE / "accounts.json.gz")["E"]["entries"]


def test_replay_each_order():
    ds, _, div = daily()
    dates = {d: i for i, d in enumerate(ds)}
    o = read(HERE / "orders.json.gz")
    t = pd.read_csv(
        HERE / "events.csv.gz", dtype={"asset": str}, float_precision="round_trip"
    )
    assert len(t) == sum(len(x) for row in o.values() for x in row.values())
    for a in t.itertuples():
        r = o[a.date][a.moment][a.asset]
        gross = -r["buy"]
        fees = r["fee"]
        assert gross + trade204.BUDGET >= fees
        held = r["lots"]
        i = dates[a.date]
        for j, n, amt, f in r["sales"]:
            assert i < j and n <= held
            for d in ds[i + 1 : j + 1]:
                gross += div[a.asset].get(d, (0, None))[0] * held * 10
            held -= n
            gross += amt
            fees += f
            i = j
        assert held == 0 and not r["failed"] and not r["split"]
        assert (
            gross - fees
        ) / trade204.BUDGET == a.net and gross / trade204.BUDGET == a.gross


def test_nav_from_dated_fills():
    ds, px, _ = daily()
    t = read(HERE / "orders.json.gz")
    s = read(HERE / "signals.json.gz")
    for flag, account in read(HERE / "accounts.json.gz").items():
        balance = peak = trade204.INITIAL
        total = blocked = mark = held = 0
        dd = carry = 0
        sells = defaultdict(int)
        settlement = defaultdict(int)
        div = defaultdict(int)
        due = defaultdict(int)
        fills = []
        for i, d in enumerate(ds):
            balance += settlement[i]
            held -= sells[i]
            total += div[i] - due[d]
            if d in s and s[d]["shock"] and flag in s[d]["flags"]:
                if held:
                    blocked += 1
                else:
                    asset = s[d]["asset"]
                    r = t[d]["early" if flag == "E" else "wait"][asset]
                    assert balance >= trade204.BUDGET
                    held = r["lots"]
                    if held:
                        fills.append(d)
                        unit = r["buy"] / held
                        balance -= r["buy"] + r["fee"]
                        for end, n, x, f in r["sales"]:
                            sells[end] += n
                            settlement[end + 1] += x - f
                        for ex, p, x in r["dist"]:
                            due[p] += x
                            div[ex] += x
            balance += due[d]
            if held:
                if d in px[asset]:
                    mark = px[asset][d][1]
                carry += (
                    unit
                    * held
                    * (date.fromisoformat(ds[i + 1]) - date.fromisoformat(d)).days
                    * 0.02
                    / 365
                )
            nav = balance + total + settlement[i + 1] + held * mark * 10
            assert account["daily"][i] == [
                d,
                balance,
                settlement[i + 1],
                total,
                held,
                nav,
            ]
            peak = max(peak, nav)
            dd = min(dd, nav / peak - 1)
        assert fills == account["entries"] and blocked == account["summary"]["blocked"]
        assert dd == account["summary"]["drawdown"]
        assert (nav - trade204.INITIAL - carry) / 100 == pytest.approx(
            account["summary"]["after"]
        )


def test_cost_controls_and_hac():
    samples, peers = inputs()
    days = daily()[0][:-5]
    out = read(HERE / "results.json")
    w = samples["W"]
    for key, r in out.items():
        x = samples[key].net
        b = samples["ordinary_" + key] if key in ("W", "E") else w.drop(x.index)
        assert r["B"]["controls"] == len(b) and r["B"]["diff"] == pytest.approx(
            x.mean() - b.gross.mean()
        )
        y = peers[key].gross.loc[x.index]
        z = x - y
        assert r["A"]["diff"] == pytest.approx(z.mean())
        moving = np.convolve((z - z.mean()).reindex(days, fill_value=0), np.ones(11))
        assert r["A"]["t"] == pytest.approx(z.sum() * np.sqrt(11 / (moving @ moving)))
        assert r["opportunity"] == pytest.approx(x.sum() / len(samples["E"]))
        if key != "E":
            assert r["filter_delta"] == pytest.approx(
                r["opportunity"] - out["W"]["opportunity"]
            )
        assert not r["watch"] and r["holm"] == 1


def test_components():
    results = read(HERE / "results.json")
    for key, t in read(HERE / "parts.json").items():
        assert sum(t["net"].values()) == pytest.approx(results[key]["avg"]["net"])
        assert sum(t["same"].values()) == pytest.approx(results[key]["A"]["same"])
    a = read(HERE / "attribution.json")["waiting"]
    assert a["common_change"] == pytest.approx(a["price"] + a["fees"])


def test_shuffles():
    draws = random_down(np.random.default_rng(205), (2, [10, 20, 40]))
    assert len(draws) == N and set(draws) == {30, 50, 60}
    result = read(HERE / "shuffle.json")
    assert sum(result["cross"].values()) == 401
    assert result["net"]["actual"] == pytest.approx(
        read(HERE / "results.json")["RF"]["opportunity"]
    )
    assert result["n"]["actual"] == 176
