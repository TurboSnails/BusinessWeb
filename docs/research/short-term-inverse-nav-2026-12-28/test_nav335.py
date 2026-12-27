import json

import numpy as np
import pandas as pd
import pytest
from final335 import changes, corrected
from nav335 import HERE, OLD, book, funding, paths
from run335 import draw
from view335 import render


def get(name):
    return json.loads((HERE / (name + ".json")).read_text())


def test_source_counts():
    src = get("sources")
    assert len(src) == len({r["key"] for r in src}) == 156
    q = get("quality")
    assert sum(map(len, q["partial"].values())) == 8
    assert len(q["fixes"]) == 11
    assert (
        sum(v[k]["compared"] for v in q["markets"].values() for k in ["spot", "perp"])
        == 12876
    )
    assert not any(
        v[k]["mismatch"] for v in q["markets"].values() for k in ["spot", "perp"]
    )


def test_zero_bar():
    a = changes()
    assert len(a) == 186455 and not a.conflict.any() and a["diff"].sum() == 79
    assert len(get("full-sources")) == 140
    t = "2021-01-11 08:08"
    w = get("tails")["BTC"][t]["spot"]
    assert (
        w["zero"]
        and w["trades"]["60"] == 6338
        and w["price"] == 35425.73
        and w["close"] == 34350.37
    )
    d = corrected("BTC", a)
    assert d.loc[t, "spot_c"] == w["price"] and d.loc[t, "spot_zero"] == 0
    assert pd.isna(d.loc["2021-03-06 02:30", "spot_c"])


@pytest.mark.parametrize("c", ["BTC", "ETH"])
def test_schedule(c):
    rows = paths()["base"][c]
    d = corrected(c, changes())
    r = rows[0]
    y = book(c, r, d, funding(), 10000)
    assert y.iloc[3].stage == "flat" and y.iloc[4].stage == "buying"
    assert y.iloc[9].stage == "hedged" and y.iloc[-6].stage == "selling"
    assert y.iloc[-1].stage == "flat" and y.iloc[-1].mark == pytest.approx(
        10000 + r["pnl"]
    )
    assert y.iloc[9].funding == 0 and y.iloc[9].sale < y.iloc[9].mark
    assert y.funding.diff().fillna(0).ne(0).sum() == 30
    assert (
        y.funding.diff()
        .fillna(0)
        .loc[(y.index.minute != 0) | (y.index.hour % 8 != 0)]
        .eq(0)
        .all()
    )


@pytest.mark.parametrize("c", ["BTC", "ETH"])
@pytest.mark.parametrize("k", ["base", "cap"])
def test_equity(c, k):
    res = get("final")[c][k]
    normal = json.loads((OLD / "results.json").read_text())[c]["main"]["modes"][
        "normal"
    ]["book"]
    audit = json.loads((OLD / "audit.json").read_text())[c]["summary"]
    assert res["all"]["profit"] == pytest.approx(
        (normal if k == "base" else audit)["profit"]
    )
    v = get("verification")[c + k]
    assert v["peakError"] < 1e-7 and np.isclose(v["end"], res["all"]["profit"] + 10000)
    assert v["orders"] == len(res["trades"]) == normal["n"]
    if k == "base":
        assert np.isclose(
            res["all"]["draws"]["settled"]["drawdown"], normal["drawdown"]
        )
    for period in ["all", "late"]:
        d = res[period]["draws"]
        assert (
            d["mark"]["drawdown"]
            <= d["hour"]["drawdown"]
            <= d["settled"]["drawdown"]
            < 0
        )
        assert d["mark"]["drawdown"] >= d["stress"]["drawdown"]
        for a in d.values():
            assert a["peak"]["time"] < a["trough"]["time"]
            assert not a["recovered"] or a["trough"]["time"] < a["recovered"]
            assert np.isclose(a["troughValue"] / a["peakValue"] - 1, a["drawdown"])
        for node in ("peak", "trough"):
            z = d["mark"][node]
            assert np.isclose(
                z["cash"] + (z["balance"] + z["face"] / z["reference"]) * z["spot"],
                z["mark"],
            )


def test_peak_before_trough():
    d = pd.DataFrame(index=pd.date_range("2020-01-01", periods=5, freq="min"))
    d["stage"] = "flat"
    d["order"] = 0
    d["filled"] = d["zero"] = False
    d["cash"] = 100.0
    for col in [
        "spot",
        "perp",
        "reference",
        "face",
        "balance",
        "funding",
        "delta",
        "high",
        "low",
        "sale",
        "mark",
    ]:
        d[col] = [100.0, 90.0, 120.0, np.nan, 110.0]
    a = draw(d, "mark")
    assert a["drawdown"] == pytest.approx(-0.1) and a["missing"] == 1
    assert a["recovered"] == "2020-01-01 00:02"
    d.iloc[2, d.columns.get_loc("high")] = 300.0
    d.iloc[2, d.columns.get_loc("low")] = 70.0
    assert draw(d, "stress")["drawdown"] == pytest.approx(110 / 300 - 1)


def test_embedded():
    assert render() == (HERE / "viewer.html").read_text()
