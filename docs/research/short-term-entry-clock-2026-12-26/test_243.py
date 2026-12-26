import json
from types import SimpleNamespace

import numpy as np
import pandas as pd
import pytest

from tape243 import CLOCK, HERE, MODES, block, decide, parse, price, valid


def test_clocks():
    assert len(CLOCK) == 48 and CLOCK[0:4] == ["0935", "0940", "0945", "0950"]
    assert CLOCK[23:25] == ["1130", "1305"] and CLOCK[-1] == "1500"


def test_demand():
    assert decide((10.0, 11.0, 9.7, 10.5, 100, 1020), 10) == (True, True, True)
    assert decide((10.0, 11.0, 10.0, 10.5, 100, 1020), 10) == (True, True, False)
    assert decide((10.1, 10.1, 9.5, 10.0, 100, 995), 10) == (True, False, True)
    assert decide((10.0, 11.0, 9.0, 10.5, 100, 1050), 10) == (True, False, False)


@pytest.mark.parametrize(
    "bar", [None, (1, 1, 1, 1, 0, 0), (10, 11, 9, 10, 20, 300), (10, 9, 8, 8, 1, 8)]
)
def test_missing(bar):
    assert not valid(bar) and not any(decide(bar, 9))


def test_duplicate():
    y = ["2021-01-04", "20210104093500000", "10", "10", "10", "10", "100", "1000"]
    assert parse([y, y], y[0])["0935"] is None


def test_volume_bounds():
    assert (
        block({"0945": (4.84, 4.84, 4.84, 4.84, 1931080.0, 9346428.0)}, "0945")[1]
        == 4.84
    )
    assert block({"0945": (10, 11, 10, 11, 19999, 200000)}, "0945")[-1] == 100


def example(**changed):
    values = {
        "N": True,
        "S": True,
        "R": False,
        "live": True,
        "code": "000001",
        "x_ok": True,
        "x_vwap": 10.1,
        "x_high": 10.3,
        "x_low": 9.8,
        "x_room": 1000,
        "cap": 10.5,
        "y_ok": True,
        "y_high": 10.2,
        "y_low": 10,
        "y_vwap": 10.11,
        "y_room": 200,
    }
    return SimpleNamespace(**(values | changed))


def test_no_fill_before_observation():
    x = example()
    assert price(x, "N", 20000, "main")[:2] == (1000, 10.1)
    assert price(x, "N", 20000, "later")[:2] == (200, 10.11)
    assert not price(x, "R", 20000, "main")[0]
    assert price(x, "S", 20000, "worst")[1] == 10.3


def test_crossing_and_board():
    x = example(x_high=10.6)
    assert price(x, "N", 20000, "main")[2] == "uncertain"
    assert price(x, "N", 20000, "worst")[1] == 10.5
    assert not price(example(code="688123", x_room=100), "S", 20000, "main")[0]


@pytest.mark.skipif(
    not (HERE / "results.json").exists(), reason="needs complete minutes"
)
def test_recompute_increments_and_cash():
    a = pd.read_csv(HERE / "events.csv.gz", float_precision="round_trip")
    results = json.loads((HERE / "results.json").read_text())
    paths = pd.read_csv(HERE / "paths.csv.gz", float_precision="round_trip")
    fills = pd.read_csv(HERE / "fills.csv.gz", float_precision="round_trip")
    for k, z in results["accounts"].items():
        p = paths[paths.rule == k]
        b = fills[fills.rule == k]
        assert z["open"] == 0 and len(b) == z["counts"]["bought"]
        np.testing.assert_allclose(p.nav, p.cash + p.exposure)
        assert b.received.sum() - b.paid.sum() == pytest.approx(z["nav"] - 1e6)
        assert (p.nav / p.nav.cummax() - 1).min() == pytest.approx(z["dd"])
    for k, z in results["tests"].items():
        x = a[a.book == k[0]]
        base = "O" if k[1] == "N" else "N"
        for mode in MODES:
            y = x[k[1] + "_" + mode] - x[base + "_" + mode]
            expected = z["mean"] if mode == "main" else z["checks"][mode]
            assert y.groupby(x.day).mean().mean() == pytest.approx(expected)
        assert (x[k[1] + "_qty"] <= x.x_room).all()


def test_exact_caps():
    from tape243 import limit_price

    assert [limit_price(x) for x in (8.6, 137.6, 8.61, 8.59)] == [
        9.03,
        144.48,
        9.04,
        9.01,
    ]


def test_weighting():
    from weight243 import reconcile

    x = pd.Series([-0.03, 0.02, 0.02], index=pd.Index(["a", "b", "b"], name="day"))
    a = reconcile(x)
    assert a["fixed"] == pytest.approx(200)
    assert a["day_mean"] == pytest.approx(-0.005)
    assert a["multiple"]["days"] == 1 and a["single"]["fixed"] == -600


def test_amounts():
    from weight243 import paired

    f = pd.DataFrame(
        [
            ["X", "a", "z", 100, 1000, 1100, "GO"],
            ["X", "a", "z", 50, 510, 550, "GN"],
            ["Y", "a", "z", 50, 100, 140, "GO"],
            ["Z", "a", "z", 50, 100, 80, "GN"],
        ],
        columns=["code", "buy", "sell", "qty", "paid", "received", "rule"],
    )
    a = paired(f, "G")
    assert (
        a["same"],
        a["quantity"],
        a["miss"],
        a["extra"],
        a["total"],
    ) == pytest.approx((-10, -50, -40, -20, -120))
