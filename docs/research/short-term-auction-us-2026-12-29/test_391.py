"""L-391. Offline checks against dated release examples and raw price streams."""
import json
from math import prod
from statistics import mean

import numpy as np
import pytest

import study391 as study


def test_public_notices():
    raw = study.read(study.AUCTIONS)["rows"]
    for term, identifier, amount in [(30, "912810UE6", 2780512000), (10, "91282CLW9", 6081224800)]:
        rows = study.events(raw, term)
        event = next(r for r in rows if r["issue"] == "2025-01-15")
        assert event["cusip"] == identifier and event["dealer"] == amount
        assert event["auction"] == ("2025-01-08" if term == 30 else "2025-01-07")
        assert not any(r["auction"] == "2019-06-21" for r in rows)
        assert study.events([r for r in raw if r["auction_date"] <= event["auction"]], term)[-1] == event


def test_prior_median_and_tie():
    raw = study.read(study.AUCTIONS)["rows"]
    items = [dict(r, primary_dealer_accepted="1", offering_amt="2")
             for r in raw if r["reopening"] == "Yes"]
    rows = study.events(items, 30)
    assert [r["high"] for r in rows[:7]] == [None] * 6 + [False]
    for r in items:
        if r["auction_date"] == rows[6]["auction"]:
            r["primary_dealer_accepted"] = "2"
    assert study.events(items, 30)[6]["high"] is True


def test_ex_date_boundary():
    q = [[100, 100]] * 6
    assert study.returns(q, [8, 0, 0, 0, 1, 2], 0, 5) == pytest.approx(300)
    assert study.returns(q, [8, 0, 0, 0, 1, 2], 0, 5, .0005) == pytest.approx(10000*(102.95/100.05-1))


@pytest.mark.parametrize("symbol", ["IEF", "TLT"])
def test_replication(symbol):
    """Rebuild decisions from sorted ratios, cash returns, and daily account marks."""
    rows = study.read(study.HERE / "trades.json.gz")[symbol]
    s = json.loads((study.HERE / "results.json").read_text())["stats"][symbol]
    days = study.read(study.CAL)["days"]["XNYS"]
    px = study.read(study.DATA / (symbol+".json.gz"))["rows"]
    div = study.read(study.CASH)[symbol]["div"]
    wealth = [100000.]
    differences = []
    net = {}
    for i, row in enumerate(rows):
        prev = [p["dealer"]/p["supply"] for p in rows[:i] if p["reopening"] == row["reopening"]]
        if len(prev) < 6:
            assert row["high"] is None
            continue
        assert row["high"] == (row["dealer"]/row["supply"] > np.median(prev[-6:]))
        start = days.index(row["issue"])
        window = days[start:start+6]
        assert window[-1] == row["exit"] and row["auction"] < window[0]
        prices = np.array([px[d][1] for d in window])
        gross = (prices[-1] + sum(div.get(d, 0) for d in window[1:]))/prices[0]-1
        assert row["gross"] == pytest.approx(gross*10000)
        if not row["high"]:
            continue
        peers = [r for r in rows if r["issue"][:4] == row["issue"][:4]
                 and r["reopening"] == row["reopening"] and r["high"] is False]
        assert row["controls"] == [p["issue"] for p in peers]
        shares = wealth[-1]/(prices[0]*1.0005)
        new_nav = prices * shares
        new_nav[-1] *= .9995
        new_nav[1:] += shares * np.cumsum([div.get(d, 0) for d in window[1:]])
        net[row["issue"]] = (new_nav[-1]/wealth[-1]-1)*10000
        assert net[row["issue"]] == pytest.approx(row["net"])
        wealth.extend(new_nav)
        if peers:
            differences.append(row["net"] - mean(p["gross"] for p in peers))
    assert s["n"] == len(net) and s["matched"] == len(differences)
    assert s["diff"] == pytest.approx(mean(differences))
    assert s["net"] == pytest.approx(mean(net.values()))
    assert s["account"]["endUSD"] == pytest.approx(wealth[-1])
    assert s["account"]["maxDrawdownPct"] == pytest.approx(max(1-wealth/np.maximum.accumulate(wealth))*100)
    assert s["adjNet"] == pytest.approx(s["net"], abs=.01)


def test_adjustment():
    stats = json.loads((study.HERE / "results.json").read_text())["stats"]
    assert stats["TLT"]["holm"] == pytest.approx(max(stats["TLT"]["p"], 2*stats["IEF"]["p"]))
    assert stats["IEF"]["holm"] == pytest.approx(2*stats["IEF"]["p"])
    assert not any(s["observe"] for s in stats.values())
