"""Replay cash, holdings and eligibility from the archived orders, independent of engine state."""

from collections import defaultdict
from datetime import date
from decimal import ROUND_HALF_UP, Decimal
from math import ceil
from statistics import mean, median

import pytest

from data203 import HERE, TAPE, B, M, daily, read
from execute203 import Book, Config, block, match
from liquidity203 import SAMPLE

T = read(TAPE)
RUN = read(HERE / "orders.json.gz")
RES = read(HERE / "results.json")
DAYS, EV, _, PX, CA = daily()


def test_limit_participation_fee():
    a = [1000, 1005, 995, 1000, 9999, 999900]
    assert match(a, True, 5, 1005, 1100, Config()) == (4, 1005, "partial")
    assert match(a, False, 5, 995, 900, Config())[1] == 995
    assert match(a, False, 5, 996, 900, Config())[0] == 0
    assert match(a, True, 5, 1005, 1005, Config())[0] == 0
    assert match(a, True, 5, 1005, 1100, Config(percent=1))[0] == 0
    assert match(a, True, 5, 1005, 1100, Config(vwap=True))[1] == 1000
    assert match(a[:-1] + [5], True, 5, 1005, 1100, Config())[2] == "bad_amount"


def test_order_does_not_see_later_volume():
    bars = {f"14:{t}": [1000] * 4 + [10000, 1000000] for t in range(46, 57)}

    def order():
        return block(Book(1000000), {M: {"d": bars}}, M, "d", True, 1000, Config())

    a = order()
    bars["14:53"] = [1000] * 4 + [0, 0]
    z = order()
    assert a["planned"] == z["planned"]
    assert a["clips"][:6] == z["clips"][:6]
    assert a["clips"][6]["requested"] == z["clips"][6]["requested"]
    assert z["clips"][6]["filled"] == 0 and z["clips"][6]["fee"] == 0
    bars["14:46"] = bars["14:53"]
    assert order()["clips"] == []


def replay(cfg, days, orders):
    n, cash = divmod(cfg["cash"], PX[B][days[0]][1] * 10)
    h = {B: n, M: 0}
    byday = defaultdict(list)
    for o in orders:
        byday[o["day"]].append(o)
    pay = defaultdict(int)
    log = []
    for d in days:
        available = h.copy()
        for k in [B, M]:
            for a in CA[k]["dividends"]:
                if d != days[0] and a["ex"] == d and h[k]:
                    pay[a["pay"]] += int(Decimal(str(a["per10"])) * 1000 * h[k])
        times = []
        for o in byday[d]:
            k = o["code"]
            assert cash == o["cash_in"] and h[k] == o["position_before"]
            assert (
                o["reference"] == ("09:35" if cfg["delay"] else "14:46")
                if o["buy"]
                else o["reference"] == "14:34"
            )
            if o["ref_issue"]:
                assert not o["clips"]
            else:
                assert len(o["clips"]) == 10
            left = o["planned"]
            fees = 0
            for j, c in enumerate(o["clips"]):
                times.append(c["time"])
                assert c["requested"] == min(10_000, ceil(left / (10 - j)))
                n = c["filled"]
                row = T[k][d][c["time"]]
                assert n <= min(c["requested"], row[4] * cfg["percent"] // 10000)
                if n:
                    assert row[2] <= c["price"] <= row[1]
                    if not cfg["vwap"]:
                        assert c["price"] == row[1 if o["buy"] else 2]
                    assert (
                        (row[1] <= o["limit"] and row[1] < o["edge"])
                        if o["buy"]
                        else (row[2] >= o["limit"] and row[2] > o["edge"])
                    )
                value = n * c["price"] * 10
                cost = (
                    max(
                        500,
                        int(
                            (Decimal(value * cfg["bp"]) / 10000).quantize(
                                Decimal(1), rounding=ROUND_HALF_UP
                            )
                        ),
                    )
                    if n
                    else 0
                )
                fees += cost
                left -= n
                if o["buy"]:
                    h[k] += n
                    cash -= value + cost
                else:
                    h[k] -= n
                    available[k] -= n
                    assert available[k] >= 0
                    cash += value - cost
                assert cash == c["cash_after"] >= 0 and cost == c["fee"]
            assert (
                o["fee"] == fees
                and cash == o["cash_out"]
                and left == o["planned"] - o["filled"]
            )
        assert times == sorted(set(times))
        cash += pay.pop(d, 0)
        nav = cash + sum(pay.values()) + sum(h[k] * 10 * PX[k][d][1] for k in h if h[k])
        log.append([d, nav, cash, sum(pay.values()), h[B], h[M]])
    return log


@pytest.mark.parametrize("k", list(RES["settings"]))
def test_replay_all_episodes(k):
    vals = []
    for x, e in zip(RUN["annual"][k], EV, strict=True):
        dates = DAYS[DAYS.index(e["start"]) - 1 : DAYS.index(x["finish"]) + 1]
        cash = replay(RES["settings"][k], dates, x["orders"])
        base = replay(RES["settings"][k], dates, [])
        assert cash[-1][-1] == x["left"] == 0 and base[1][1] == x["capital"]
        assert cash[-1][1] == x["active"] and base[-1][1] == x["passive"]
        val = (cash[-1][1] - base[-1][1]) / base[1][1]
        assert val == pytest.approx(sum(x["parts"].values()), abs=1e-12)
        assert val == pytest.approx(x["net"])
        vals.append(val)
    assert RES["cases"][k]["mean"] == pytest.approx(mean(vals))


@pytest.mark.parametrize("idx,name", [(0, "active"), (1, "passive")])
def test_full_path(idx, name):
    run = RUN["continuous"]
    orders = (
        [o for episode in run["active"] for o in episode["orders"]]
        if idx == 0
        else run["passive"]
    )
    log = replay(RES["settings"]["main"], DAYS, orders)
    assert log == run["logs"][idx]
    days = (date.fromisoformat(DAYS[-1]) - date.fromisoformat(DAYS[0])).days
    z = RES["continuous"][name]
    assert (log[-1][1] / 1e8) ** (365.25 / days) - 1 == pytest.approx(z["cagr"])
    peak = dd = 0
    for r in log:
        peak = max(peak, r[1])
        dd = min(dd, r[1] / peak - 1)
    assert dd == pytest.approx(z["dd"])


def test_forecast_history_and_units():
    x = read(HERE / "liquidity.json")
    prior = read(SAMPLE)
    for k, v in x["volume"].items():
        assert len(v) == 24
        assert all(abs(q["normalized_error"]) < 1e-6 for q in v.values())
        assert len(prior[k]["past"]) == 240
    for e, r in zip(EV, x["rows"], strict=True):
        assert len(r["history"]) == 20 and max(r["history"]) < e["start"]
        assert r["forecast"] == median(min(v) for v in r["history"].values())
    assert read(HERE / "audit.json")["over_100"] == 5
