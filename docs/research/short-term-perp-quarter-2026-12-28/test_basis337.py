import json
from datetime import timedelta

import numpy as np
import pandas as pd
import pytest
from audit337 import replay
from basis337 import FEE, HERE, account, panels, ready
from capacity337 import paired
from inference337 import blocks, infer


def read(k):
    return json.loads((HERE / (k + ".json")).read_text())


@pytest.fixture(scope="module")
def data():
    return panels("BTC")[0]


def test_sources():
    for k, count in [("sources", 396), ("repairs", 10), ("minuteSources", 176)]:
        s = read(k)
        assert len(s) == len({r["url"] for r in s}) == count
        assert all(len(r["sha"]) == 64 for r in s)


def test_boundaries(data):
    z = data.copy()
    z.iloc[:4, z.columns.get_loc("forecast")] = [
        4 * FEE,
        -4 * FEE,
        4 * FEE + 1e-9,
        -4 * FEE - 1e-9,
    ]
    x = ready(z, "Q", 17)
    y = ready(z, "P", 17)
    assert x.active.iloc[:4].tolist() == [False, False, True, False]
    assert y.active.iloc[:4].tolist() == [False, False, False, True]
    assert (x.index + timedelta(days=10) < x.expiry).all()
    assert x.expiry.nunique() == 22 and len(x) == 1701
    assert not (x.active & y.active).any()
    np.testing.assert_allclose(x.net + y.net, -0.7 * x.cost / x.mark)


def test_no_future(data):
    z = data.copy()
    z["Q17"] = z.Q17 * 1.02
    z["Q17high"] *= 1.02
    z["Q17low"] *= 1.02
    z["cash"] = z.cash + 50
    assert ready(z, "P", 17).active.equals(ready(data, "P", 17).active)


def test_late_exit(data):
    z = data.copy()
    z.loc[z.index[10], "17vol"] = 0
    z.loc[z.index[0], "forecast"] = 0.03
    x = ready(z, "Q", 17)
    assert x.iloc[0].missOut and x.iloc[0].exitHour == 18
    o, s = account(x, "Q")
    assert s["delayed"] == 1 and o.iloc[0].day == z.index[0]
    assert ((o.day.shift(-1) - o.exit).dropna().dt.days >= 1).all()
    z.loc[z.index[10], ["18vol", "19vol"]] = 0
    with pytest.raises(RuntimeError, match="unpriced exit"):
        account(ready(z, "Q", 17), "Q")


def test_capacity():
    a = pd.DataFrame(
        {"volume": [10.0, 0.0] + [0.0] * 58, "buy": [8.0, 0.0] + [0.0] * 58},
        index=pd.date_range("2022-01-01", periods=60, freq="min"),
    )
    b = a.copy()
    b.iloc[0] = [7.0, 3.0]
    assert paired(a, b, True)["side5"] == 2
    assert paired(a, b, False)["side5"] == 4
    assert paired(a, b.shift(1, fill_value=0), True)["total5"] == 0
    with pytest.raises(AssertionError):
        paired(a, b.iloc[:-1], False)


def test_actual_orders():
    c = pd.read_csv(HERE / "capacity.csv")
    s = read("results")
    for key, z in c.groupby("rule"):
        r = s[key]["accounts"]["normal"]
        assert len(z) == r["n"]
        assert np.isclose(z.pnl.sum(), r["profit"])
        assert (z.total5 <= z.total60 + 1e-10).all()
        assert (z.side5 <= z.total5 + 1e-10).all()
        for f, values in read("capacity")[key].items():
            for scale, q in values.items():
                assert (z[f] >= int(scale) - 1e-9).sum() == q["fit"]


def test_inference():
    x = pd.read_csv(HERE / "events.csv.gz", parse_dates=["day"])
    idx = blocks()
    assert idx.shape == (19999, 66)
    s = read("results")
    for key, z in x[(x.hour == 17) & ~x.missIn & ~x.missOut].groupby("rule"):
        a = z[z.active]
        r = s[key]
        assert len(a) == r["base"]["n"]
        assert np.isclose(a.net.mean(), r["base"]["mean"])
        net, diff = infer(z.set_index("day"), idx)
        assert np.isclose(net["t"], r["net"]["t"])
        assert np.isclose(diff["p"], r["delta"]["p"])
        assert r["holm"] >= max(net["p"], diff["p"]) and not r["watch"]


def test_replay():
    assert (
        replay() == read("audit") == {"windows": 13608, "priced": 13596, "orders": 387}
    )
