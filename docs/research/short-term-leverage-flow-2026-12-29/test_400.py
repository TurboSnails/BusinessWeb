"""Check timing, matching and daily cash accounts independently of vectorized signals."""
import json
from statistics import mean, median, stdev

import numpy as np
import pytest

import study400 as study


def test_prior_window():
    x = np.array([1, 4, 7, 3, 2])
    np.testing.assert_allclose(study.prior(x, 3), [np.nan]*3+[4, 4])


def test_future_data_cannot_change_decision():
    x = np.random.default_rng(400).uniform(1, 5, (300, 6))
    a = np.arange(300.) + 10
    b = a[::-1].copy()
    initial = study.signals(x, np.zeros(300), a, b)
    a[280:] *= 100
    b[280:] *= 2
    x[281:] *= 3
    modified = study.signals(x, np.zeros(300), a, b)
    for left, right in zip(initial, modified, strict=True):
        np.testing.assert_allclose(left[:281], right[:281])
    assert modified[2][281] != initial[2][281]


def test_pairing_rules():
    def make(day, loss, z, high=False):
        return dict(signal=day, loss=loss, z=z, high=high, gross=0, net=-10,
                    pressurePct=2, overnight=0, double=-20)
    target = make("2020-03-04", 150, 2, True)
    cases = [("2021-03-05", 150, 2), ("2020-05-01", 99, 2), ("2020-06-01", 150, 2.6),
             ("2020-07-01", 170, 2.3), ("2020-08-01", 130, 2.1), ("2020-09-01", 170, 2.1),
             ("2020-10-01", 200, 1.5)]
    study.match([target]+[make(*c) for c in cases])
    assert target["controls"] == ["2020-08-01", "2020-09-01", "2020-07-01"]


@pytest.mark.parametrize("sym", ["QQQ", "SPY"])
def test_full_series(sym):
    attrs = study.read(study.AUM)
    a, b = [attrs["funds"][symbol]["usd"] for symbol in study.PAIRS[sym]]
    days = attrs["days"]
    px = study.read(study.PRICES)[sym]
    cal = study.read(study.CAL)["days"]["XNYS"]
    prices = dict(zip(cal, px["rows"], strict=True))
    turnover = [prices[d][1]*prices[d][4] for d in days]
    loss = [None]+[1-(prices[d][1]+px["div"].get(d, 0))/prices[p][1]
                   for p, d in zip(days, days[1:])]
    coeff = [None]*20 + [(6*a[i-1]+12*b[i-1])/median(turnover[i-20:i])
                         for i in range(20, len(days))]
    rows = study.read(study.HERE/"trades.json.gz")[sym]
    event = {r["signal"]: r for r in rows}
    s = json.loads((study.HERE/"results.json").read_text())["stats"][sym]
    wealth = [100000.]
    deltas = []
    for i, d in enumerate(days):
        if d < "2011-05":
            continue
        sd = stdev(loss[i-20:i])
        if loss[i] < sd:
            assert d not in event
            continue
        r = event[d]
        assert r["coeff"] == pytest.approx(coeff[i])
        assert r["sigma"] == pytest.approx(sd*10000)
        assert r["high"] == (coeff[i] > median(coeff[i-252:i]))
        assert r["entry"] == cal[cal.index(d)+1]
        op, cl = prices[r["entry"]][:2]
        net = (cl*.9995/op/1.0005 - 1)*10000
        assert net == pytest.approx(r["net"])
        if r["high"]:
            shares = wealth[-1]/(op*1.0005)
            wealth.extend([shares*op, shares*cl*.9995])
            peers = [p for p in rows if not p["high"] and p["signal"][:4] == d[:4]
                     and abs(p["loss"]-r["loss"]) <= 50 and abs(p["z"]-r["z"]) <= .5]
            ranked = sorted((abs(p["loss"]-r["loss"]), abs(p["z"]-r["z"]), p["signal"])
                            for p in peers)
            assert [z[2] for z in ranked[:3]] == r["controls"]
            if peers:
                deltas.append(net - mean(event[k]["gross"] for k in r["controls"]))
    assert s["diff"] == pytest.approx(mean(deltas))
    assert s["account"]["endUSD"] == pytest.approx(wealth[-1])
    assert s["account"]["maxDrawdownPct"] == pytest.approx(
        max(1-wealth/np.maximum.accumulate(wealth))*100)
    assert s["holm"] == 1 and not s["observe"]
