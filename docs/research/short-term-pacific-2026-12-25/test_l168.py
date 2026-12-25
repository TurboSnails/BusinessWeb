"""Synthetic boundary cases and daily replay of the frozen sample."""
from datetime import date, datetime, time
import json
import math
from statistics import fmean

import pytest

import l168 as m


def test_us_compounds_includes_previous_excludes_today():
    dates = [date(2024, 3, d) for d in (7, 8, 11, 12)]
    prices = [100, 101, 102, 50]
    assert m.shock(dates, prices, dates[1], dates[3])[0] == "up"
    assert m.shock(dates, [100, 101, 98, 200], dates[1], dates[3])[0] == "down"
    assert m.shock(dates, prices, dates[1], dates[2])[0] == "control"
    assert m.shock(dates, prices, dates[0], dates[3]) == ("long_break", None)
    assert m.shock(dates, prices, date(2024, 3, 9), dates[2]) == ("no_us", None)
    assert [datetime.combine(d, time(16), m.NY).astimezone(m.ASIA).hour for d in dates] == [5, 5, 4, 4]


def test_limits_dividend_split_and_fee():
    d = date(2021, 1, 4)
    b = m.bar(d, 109.5, 90.5, 101, True, dividend=1)
    assert not b.buy and not b.sell
    assert m.window([b, b], 0) == []
    assert m.net([], .001, .001) == 0
    hk = m.bar(d, 109.5, 90.5, 101, False, dividend=1)
    assert hk.buy and hk.sell
    bars = [m.bar(d, 110, 112, 101, False, dividend=1),
            m.bar(date(2021, 1, 5), 55, 56, 112, False, dividend=1, units=2)]
    marks = m.window(bars, 0)
    assert marks == pytest.approx([112/110, 114/110])
    assert m.net(marks, .001, .001) == pytest.approx(114/110 * .999 / 1.001**2 - 1)


def test_deferral_incomplete_exit_and_overlapping_signals():
    bars = [m.Bar(date(2021, 1, d), 100, 100) for d in range(4, 10)]
    bars[1] = m.bar(date(2021, 1, 5), None, None, 100, True)
    bars[2] = m.bar(date(2021, 1, 6), 100, 90, 100, True)
    bars[3] = m.bar(date(2021, 1, 7), 90, 95, 90, True)
    assert m.window(bars[:3], 0) is None and m.window(bars, 5) is None
    assert m.window(bars, 0) == pytest.approx([1, 1, .9, .95])
    acct, paths = m.account(bars, {i: m.window(bars, i) for i in range(5)}, 0)
    assert list(paths) == [0, 4] and acct["trades"] == 2
    assert acct["mdd"] == pytest.approx(-.1)


def test_hac_calendar_grid_and_holm():
    assert m.hac(14, {1: 0., 12: 2.})["se"] == pytest.approx(2**-.5)
    assert m.hac(14, {1: 0., 2: 2.})["se"] == pytest.approx(1 / math.sqrt(22))
    rows = [dict(p=x) for x in [.02, .005, .006, .2, .7, .013]]
    m.holm(rows)
    assert [r["holm"] for r in rows] == pytest.approx([.06, .03, .03, .4, .7, .052])
    record = dict(account=dict(trades=60), net=.01, t=3, holm=.05,
                  **{k: dict(diff=.01) for k in ("before", "after", "double", "slip")})
    assert m.watch(record)
    for k in ("before", "after", "double", "slip"):
        assert not m.watch({**record, k: dict(diff=0.)})


@pytest.fixture(scope="module")
def data():
    m.load("plan")
    return m.markets(), m.spy()


def test_market_calendars_and_suspension(data):
    markets, us = data
    assert {str(x.day) for x in markets["2800"][1:]} == {
        d for d, _ in json.loads((m.ROOT / "data-raw/market-radar/hsi.json").read_bytes())
        if str(m.START) <= d <= str(m.END)}
    bars = markets["159915"]
    index = {b.day: i for i, b in enumerate(bars)}
    i = index[m.HALT]
    assert not bars[i].buy and not bars[i].sell
    assert not bars[i+1].buy and bars[i+1].sell and bars[i+1].gap is None
    assert m.window(bars, i-1)[-1] == pytest.approx(3.222 / 3.102)
    for d in m.CIRCUIT:
        assert not bars[index[d]].sell
    for code in markets:
        days = markets[code]
        assert days[-1].day == m.END
        assert m.shock(*us, days[-2].day, days[-1].day)[0] == "no_us"


@pytest.mark.parametrize("code", ["2800", "510300", "159915"])
def test_replay_and_matching(data, code):
    markets, us = data
    bars = markets[code]
    fee = .001 if code == "2800" else .0008
    events, controls, _, daily = m.samples(bars, us)
    for side in ("up", "down"):
        hits = events[side]
        stats, detail = m.evaluate(bars, hits, controls, fee)
        # Independent daily inventory replay, including stale marks and blocked sales.
        wealth = high = 1.
        drawdown = shares = 0.
        bought = []
        for i, b in enumerate(bars):
            if shares:
                shares *= b.units * (1 + b.dividend/b.close)
                wealth = shares * b.close
                if b.sell:
                    wealth *= 1-fee
                    shares = 0.
            elif i in hits and b.buy:
                shares = wealth / (b.op * (1+fee))
                bought.append(i)
                wealth = shares * b.close
            high = max(high, wealth)
            drawdown = min(drawdown, wealth/high-1)
        assert shares == 0 and bought == [r["local_index"] for r in detail if r["entered"]]
        assert wealth == pytest.approx(stats["account"]["final"])
        assert drawdown == pytest.approx(stats["account"]["mdd"])
        for r in detail:
            d = date.fromisoformat(r["day"])
            pool = [row[-1] for row in daily if row[1] == "control"
                    and m.group(date.fromisoformat(row[0])) == m.group(d)]
            assert r["matched"] == pytest.approx(fmean(pool))
            assert r["diff"] == pytest.approx(r["net"] - fmean(pool))
