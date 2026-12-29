"""Verify L-396 from raw calendar, payment records and price streams."""
import json
from datetime import date
from statistics import mean, median

import pytest

import study396 as study


def test_extract_issuer_fields():
    payload = {"exDate": {"value": [20020903]}, "recordDate": {"value": [20020905]},
               "payableDate": {"value": [20020912]}, "totalDistribution": {"value": ["0.372608"]}}
    from capture396 import extract
    assert extract(json.dumps(payload, separators=(",", ":")).encode()) == [
        ["2002-09-03", "2002-09-05", "2002-09-12", .372608]]


def test_entitlement():
    # Entry-day distribution is not earned. Ex-date on exit does count.
    days = list(range(22))
    q = [[100, 100, 100, 100, 1000, 100]]*22
    row = study.interval(days, q, {19: 4, 20: 2, 21: 1}, set(), 19)
    assert row["gross"] == pytest.approx(200)
    assert row["net"] == pytest.approx(10000*(101.95/100.05-1))
    assert row["lateGross"] == pytest.approx(100)


def test_skip_closed_market():
    days = study.read(study.CALENDAR)["days"]["XNYS"]
    events = [["2023-04-03", "2023-04-04", "2023-04-07", .2],
              ["2023-05-01", "2023-05-05", "2023-05-05", .3]]
    kept, skipped = study.schedule(events, days, {"2023-04-03": .2, "2023-05-01": .3})
    assert not kept and skipped == ["2023-04-07", "2023-05-05"]


@pytest.mark.parametrize("sym", ["TLT", "IEF", "SHY"])
def test_rebuild(sym):
    calendar = study.read(study.CALENDAR)["days"]["XNYS"]
    prices = study.read(study.DATA / (sym + ".json.gz"))["rows"]
    sessions = [d for d in calendar if d in prices]
    pay = study.read(study.PAYMENTS)[sym]["events"]
    div = {x: amount for x, _, _, amount in pay}
    paydays = {p for _, _, p, _ in pay}
    rows = study.read(study.HERE / "trades.json.gz")[sym]
    s = study.read(study.HERE / "results.json")["stats"][sym]
    assert paydays - set(sessions) == {"2023-04-07"}
    assert [row["entry"] for row in rows] == sorted(paydays & set(sessions))

    def calc(i, fee):
        a, b = sessions[i:i+2]
        buy = prices[a][1]*(1+fee)
        sell = prices[b][1]*(1-fee)+div.get(b, 0)
        return (sell-buy)/buy*10000

    diffs, wealth = [], [100000.]
    for row in rows:
        day = row["entry"]
        i = sessions.index(day)
        assert row["exit"] == sessions[i+1]
        assert row["net"] == pytest.approx(calc(i, .0005))
        assert row["cash"] == 0
        assert row["volumeRatio"] == pytest.approx(
            prices[sessions[i+1]][4] / median(prices[d][4] for d in sessions[i-19:i+1]))
        peers = [j for j in range(max(i-24, 19), min(len(sessions)-2, i+25))
                 if sessions[j][:7] == day[:7] and sessions[j] not in paydays
                 and date.fromisoformat(sessions[j]).weekday() == date.fromisoformat(day).weekday()]
        assert [p["entry"] for p in row["controls"]] == [sessions[j] for j in peers]
        assert row["eom"] == (sessions[i + 1][:7] != sessions[i + 4][:7])
        diffs.append(calc(i, .0005) - mean(calc(j, 0) for j in peers))
        bought = wealth[-1]/1.0005
        wealth.extend((bought, bought*prices[sessions[i+1]][1]*.9995/prices[day][1]))
    assert s["diff"] == pytest.approx(mean(diffs))
    assert s["account"]["endUSD"] == pytest.approx(wealth[-1])
    assert s["account"]["maxDrawdownPct"] == pytest.approx(
        max(100*(1-v/max(wealth[:i+1])) for i, v in enumerate(wealth)))
    assert s["adjNet"] == pytest.approx(s["net"], abs=.01)
    assert s["holm"] == 1 and not s["observe"]
