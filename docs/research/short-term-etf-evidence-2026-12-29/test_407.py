"""Offline checks with the Tencent tape, direct date matching and cash arithmetic."""
from decimal import Decimal as D, ROUND_HALF_UP
from math import prod
from statistics import mean

import pytest

import study407 as lab


def test_downloaded_market_notice_dates():
    halt = lab.read(lab.HERE / "halts.json")
    assert len(halt) == 11
    assert "2026-05-14" in halt
    bars = lab.read(lab.HERE / "close.json.gz")["513310"]
    daily = lab.read(lab.HERE / "prices.json.gz")["513310"]["mirror"]
    for d, meta in halt.items():
        assert meta["exchangeClosedThroughClose"]
        assert d in daily and d not in bars["60"]["rows"] and d not in bars["15"]["rows"]


def test_cash_on_ex_date():
    r = dict(buy=1000, sell=970, entry="2024-08-12", exit="2024-08-13")
    lab.payout(r, {"2024-08-12": 10, "2024-08-13": 30})
    assert r["free"] == pytest.approx(0)
    assert r["gain"] == pytest.approx(100*(1-(.970*.999+.030)/1.001))


@pytest.mark.parametrize("c", ["513800", "513310"])
def test_every_plan(c):
    tape = lab.read(lab.HERE / "prices.json.gz")[c]["mirror"]
    prices = {d: D(p) for d, p in tape.items()}
    days = sorted(prices)
    records = lab.read(lab.HERE / "evidence.json.gz")[c]
    nav = records["nav"]
    blocked = set(lab.read(lab.HERE / "halts.json")) if c == "513310" else set()
    strict = {d for d, title, _ in records["notices"]
              if ("停牌" in title or "复牌" in title) and "估值" not in title}
    income = {"2024-08-13": D(".03")} if c == "513800" else {}
    rows = lab.read(lab.HERE / "events.json.gz")[c]
    assert len(rows) == len(days)-9
    s = lab.read(lab.HERE / "results.json")["funds"][c]["stats"]

    def limit(i, multiplier):
        ref = prices[days[i-1]] - income.get(days[i], 0)
        return (ref*multiplier).quantize(D(".001"), rounding=ROUND_HALF_UP)

    for i, r in enumerate(rows, 3):
        assert r["date"] == days[i] and r["source"] == days[i-3]
        assert r["high"] == (prices[days[i-3]] >= D("1.03")*D(str(nav[days[i-3]])))
        if i >= 5:
            assert r["older"] == (prices[days[i-5]] >= D("1.03")*D(str(nav[days[i-5]])))
        a = i+1
        for banned, status, key in [(blocked, "status", "gain"), (strict, "strictStatus", "strict")]:
            if days[a] in banned or prices[days[a]] >= limit(a, D("1.1")):
                assert r[status] == "cash" and r[key] == 0
                continue
            sell = next((j for j in range(a+5, min(a+26, len(days)))
                         if days[j] not in banned and prices[days[j]] > limit(j, D(".9"))), None)
            assert r[status] == ("sold" if sell is not None else "marked")
            b = sell if sell is not None else min(a+25, len(days)-1)
            dist = sum(v for d, v in income.items() if days[a] < d <= days[b])
            proceeds = prices[days[b]] * D(".999") + dist
            outlay = prices[days[a]] * D("1.001")
            assert r[key] == pytest.approx(float(100*(outlay-proceeds)/outlay))
            if status == "status":
                assert r["entry"] == days[a] and r["exit"] == days[b]
    assert mean(r["gain"] for r in rows if r["high"]) == pytest.approx(s["high"]["gain"])
    for i, phase in enumerate(s["phases"]):
        sample = []
        for r in rows[i::6]:
            if r["status"] == "cash" or (sample and sample[-1]["exit"] > r["date"]):
                continue
            sample.append(r)
        for name, skip in [("rule", "high"), ("base", None), ("notice", "warning")]:
            net = prod(1-r["gain"]/100 for r in sample if not skip or not r[skip])
            assert phase[name] == pytest.approx(100*(net-1))
        start, end = sample[0]["entry"], sample[-1]["exit"]
        cash = sum(float(v) for d, v in income.items() if start < d <= end)
        expect = (float(prices[end])*.999 + cash)/(float(prices[start])*1.001)
        assert phase["hold"] == pytest.approx(100*(expect-1))


def test_holm_family_and_sparse_signal():
    result = lab.read(lab.HERE / "results.json")
    tests = sorted(result["holm"].values())
    assert len(tests) == 15
    for i, (p, adjusted) in enumerate(tests):
        assert adjusted == pytest.approx(min(1, max((15-j)*v[0] for j, v in enumerate(tests[:i+1]))))
    assert not any(r["observe"] for r in result["funds"].values())
    assert result["funds"]["513800"]["stats"]["trim"] is None
    assert result["funds"]["513310"]["stats"]["unresolved"] == 7
