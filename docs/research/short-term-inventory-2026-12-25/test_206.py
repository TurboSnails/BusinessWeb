"""Rebuild all intraday fills without calling the original order engine."""

from collections import defaultdict
from datetime import date
from fractions import Fraction
from math import ceil, floor

import numpy as np
import pytest

from data206 import CASH, CODES, HERE, MORNING, SEED, SIGNALS, B, daily, md, read
from stats206 import events


def fill(rows, qty, buy, cap, ref, width, mode):
    left = qty
    value = fee = 0
    for j, (o, h, l, c, v, z) in enumerate(rows):
        if v < 2000 or not 0 < l <= c <= h or not l <= o <= h:
            continue
        price = Fraction(10 * z, v)
        if not l - 1 <= price <= h + 1:
            continue
        if buy and (h > cap or 1000 * h >= (1000 + width) * ref):
            continue
        if not buy and 1000 * l <= (1000 - width) * ref:
            continue
        units = min(ceil(left / (10 - j)), v // 2000)
        if not units:
            continue
        p = ceil(price) if buy else floor(price)
        if mode == "worst":
            p = h if buy else l
        cost = min(h, max(l, p)) * units * 10
        fee += max(500, floor(cost * (6 if mode == "double" else 3) / 10000 + 0.5))
        left -= units
        value += cost
    return qty - left, value, fee


def reference(k, d, px, div, ds, i):
    j = i - 1
    while ds[j] not in px[k]:
        j -= 1
    p = px[k][ds[j]][1]
    if k == "510500" and d == "2022-08-29":
        p = round(p / 1.14539)
    return p - div[k].get(d, (0, None))[
        0
    ], 195 if k == "588000" or k == "159915" and d >= "2020-08-24" else 95


def test_core():
    ds, px, div = daily()
    cores = read(HERE / "core.json.gz")
    with np.load(MORNING) as early, np.load(md.TAPE) as z:
        for k, t in cores.items():
            first = max(min(px[k]), ds[0])
            start = ds.index(first)
            units = mark = 0
            paid = SEED
            receipts = 0
            pay = defaultdict(int)
            for i, d in enumerate(ds):
                assert t["inventory"][i] == units // 100
                if d in div[k]:
                    ticks, due = div[k][d]
                    pay[due] += floor(units * ticks / 10 + 0.5)
                receipts += pay.pop(d, 0)
                if start < i < start + 20:
                    q = early[k + "_opening"][i - start].tolist()
                    if not md.data203.issue(q):
                        cap = ceil(Fraction(q[3] * 101, 100))
                        size = max(0, floor((paid - 5000) / cap / 10 / 1.0003))
                        ref, w = reference(k, d, px, div, ds, i)
                        n, x, f = fill(
                            z[k][i, 10:20].tolist(), size, True, cap, ref, w, "base"
                        )
                        if n:
                            assert t["fills"][str(i)] == [n, x, f]
                            paid -= x + f
                            units += n * 100
                if d in px[k]:
                    mark = px[k][d][1]
                assert (
                    t["nav"][i]
                    == (paid + receipts + sum(pay.values())) * 10 + units * mark
                )
                if k == "510500" and d == "2022-08-26":
                    units = ceil(Fraction(units * 114539, 100000))
                    assert units == 20961


def test_membership():
    sig = read(SIGNALS)
    df = events()
    ds = daily()[0]
    expected = set()
    for i, d in enumerate(ds[:-1]):
        s = sig.get(d)
        if not s or not s["shock"] or "W" not in s["flags"]:
            continue
        flag = "N" in s["flags"]
        for k in s["wait"] if flag else [s["asset"]]:
            expected.add((d, ds[i + 1], k, k == s["asset"], flag))
    assert len(df) == len(expected) == 685
    assert set(df.iloc[:, :5].itertuples(index=False, name=None)) == expected


def test_all_orders_and_cash():
    ds, px, div = daily()
    core = read(HERE / "core.json.gz")
    orders = read(HERE / "orders.json.gz")
    with np.load(MORNING) as a, np.load(md.TAPE) as p:
        buy = {k: a[k].tolist() for k in CODES}
        sell = {k: p[k][:, :10].tolist() for k in CODES}
        index = {ds[i]: (j, i) for j, i in enumerate(a["dates"].tolist())}
    for d, assets in orders.items():
        row, i = index[d]
        for k, scenarios in assets.items():
            bars = buy[k][row]
            if d == "2016-01-07":
                bars = bars[:7] + [[0] * 6] * 14
            valid = not md.data203.issue(bars[0]) and (k, d) != ("510500", "2022-08-26")
            for mode, t in scenarios.items():
                rate = 6 if mode == "double" else 3
                lo = 11 if mode == "late" else 1
                cap = ceil(Fraction(bars[0][3] * 101, 100)) if valid else 1
                size = (
                    floor(Fraction((B - 5000) * 1000, cap * (10000 + rate)))
                    if valid
                    else 0
                )
                target = min(size, core[k]["inventory"][i])
                assert target <= t["inventory"] and size == t["target"]
                ref, w = reference(k, d, px, div, ds, i)
                n, x, f = fill(bars[lo : lo + 10], target, True, cap, ref, w, mode)
                assert (n, x, f) == (t["lots"], t["paid"], t["fee"]) and x + f <= B
                left = n
                sales = []
                total = -x - f
                for j in range(i, t["end"] + 1):
                    if not left:
                        break
                    if j > i:
                        total += left * 10 * div[k].get(ds[j], (0, None))[0]
                    if ds[j] in ["2016-01-04", "2016-01-07"]:
                        continue
                    ref, w = reference(k, ds[j], px, div, ds, j)
                    u, y, g = fill(sell[k][j], left, False, None, ref, w, mode)
                    assert u <= core[k]["inventory"][j]
                    if u:
                        sales.append([j, u, y, g])
                    left -= u
                    total += y - g
                assert not left and sales == t["sales"] and total / B == t["net"]


def test_daily_account():
    ds, px, _ = daily()
    df = events()
    codes = df[df.chosen & df.trigger].set_index("date").asset.to_dict()
    core = read(HERE / "core.json.gz")
    orders = read(HERE / "orders.json.gz")
    for mode, a in read(HERE / "accounts.json.gz").items():
        flow = defaultdict(int)
        trade_value = defaultdict(int)
        incoming = defaultdict(int)
        cost = 0
        last = -1
        used = []
        for i, d in enumerate(ds):
            if d not in codes or i <= last:
                continue
            k = codes[d]
            t = orders[d][k][mode]
            if not t["lots"]:
                continue
            used.append(d)
            flow[i] -= t["paid"] + t["fee"]
            for j, n, x, f in t["sales"]:
                incoming[j] += x - f
                flow[j + 1] += x - f
                span = max(1, (date.fromisoformat(ds[j]) - date.fromisoformat(d)).days)
                cost += span * 0.02 / 365 * n * t["paid"] / t["lots"] / 100
                mark = 0
                for u in range(i, j):
                    if ds[u] in px[k]:
                        mark = px[k][ds[u]][1]
                    trade_value[u] += n * mark * 10
            for j, pay, m in t["dist"]:
                flow[ds.index(pay)] += m
                for u in range(j, ds.index(pay)):
                    trade_value[u] += m
            last = t["end"]
        assert used == a["accepted"]
        cash = CASH
        peak = 1_000_000_000
        dd = 0
        for i, d in enumerate(ds):
            cash += flow[i]
            assert cash >= 0
            nav = (cash + incoming[i] + trade_value[i]) * 10 + sum(
                core[k]["nav"][i] for k in CODES
            )
            assert a["daily"][i][-1] == nav
            peak = max(nav, peak)
            dd = min(dd, nav / peak - 1)
        assert a["summary"]["extra"] == (cash - CASH) / 100
        assert a["summary"]["dd"] == pytest.approx(dd)
        assert a["summary"]["carry"] == pytest.approx(cost)


def test_bridge():
    df = events()
    chosen = df[df.trigger & df.chosen]
    assert len(chosen) == 107 and chosen.paper.mean() == pytest.approx(
        0.004699, abs=0.0000005
    )
    assert chosen.limited.sum() == 16 and chosen.delayed.sum() == 2
    assert np.allclose(chosen.gross - chosen.fees, chosen.net)
    assert read(HERE / "checks.json")["mean"]["actual_net"] == pytest.approx(
        chosen.net.mean()
    )


def test_delay():
    data = read(HERE / "delay.json")
    stats = read(HERE / "results.json")
    for mode, t in data.items():
        x = t["dollars"]
        assert x["net"] == pytest.approx(x["mark"] + x["later"])
        assert x["net"] == pytest.approx(stats["accounts"][mode]["extra"])
        assert x["later"] == pytest.approx(
            sum(v["path"][-1]["pnl"] - v["path"][0]["pnl"] for v in t["delayed"])
        )
    assert data["base"]["dollars"]["mark"] == pytest.approx(-22.06)
    assert data["base"]["delayed"][0]["path"][1]["pnl"] == -13455.70


def test_queue():
    q = read(HERE / "queue.json")
    assert len(q["changes"]) == 1
    change = q["changes"][0]
    assert change["date"] == "2015-07-07"
    with np.load(md.TAPE) as z:
        tape = z["159915"]
    ds = daily()[0]
    remaining = 443
    total = -9753140 - 5000
    for d, n, x, f in change["sales"]:
        bars = tape[ds.index(d), :10].tolist()
        assert fill(bars, remaining, False, None, 1, 1000, "base") == (n, x, f)
        remaining -= n
        total += x - f
    assert remaining == 0 and total / 100 == change["pnl"]
    assert q["pnl"] == pytest.approx(13008.07 - change["base"] + change["pnl"])


def test_hac():
    ds = daily()[0]
    res = read(HERE / "results.json")
    z = events()
    x = z[z.chosen & z.trigger].set_index("date").net
    for tag, y in [
        ("A", z[~z.chosen].groupby("date").gross.mean()),
        ("B", z[z.chosen & ~z.trigger].set_index("date").gross),
    ]:
        u = (x - x.mean()).reindex(ds, fill_value=0) / len(x)
        v = (y - y.mean()).reindex(ds, fill_value=0) / len(y)
        w = np.convolve(u - v, np.ones(11))
        assert res[tag]["t"] == pytest.approx(
            (x.mean() - y.mean()) * np.sqrt(11 / (w @ w))
        )
