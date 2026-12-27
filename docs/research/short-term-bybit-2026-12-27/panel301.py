"""Validate the raw V5 archive, using actual interval timestamps."""

import gzip
import json
from datetime import timedelta

import numpy as np
import pandas as pd

from fetch301 import FIRST, HERE, STOP

COINS = ("BTC", "ETH")
DAYS = pd.date_range(
    pd.to_datetime(FIRST, unit="ms"),
    pd.to_datetime(STOP, unit="ms"),
    freq="D",
    inclusive="left",
)


def source():
    x = pd.read_csv(
        HERE / "tape.csv.gz",
        names=[
            "coin",
            "kind",
            "ms",
            "open",
            "high",
            "low",
            "close",
            "volume",
            "turnover",
        ],
    )
    patch = json.loads(gzip.decompress((HERE / "patch.json.gz").read_bytes()))
    restored = pd.DataFrame(
        [r for chunk in patch for r in chunk["rows"]], columns=x.columns
    )
    if len(restored):
        restored[restored.columns[3:]] = restored[restored.columns[3:]].astype(float)
        x = pd.concat([x, restored], ignore_index=True)
    x.index = pd.to_datetime(x.ms, unit="ms")
    assert not x.duplicated(["coin", "kind", "ms"]).any()
    return x


def quotes(c, x):
    specs = json.loads((HERE / "specs.json").read_text())
    for k in ("spot", "linear"):
        a = x[(x.coin == c) & (x.kind == k)].sort_index().copy()
        tol = np.maximum(a.high * 1e-6, float(specs[c + k]["tick"]) / 2)
        a["price"] = a.turnover / a.volume.where(a.volume > 0)
        bad = (a.price < a.low - tol) | (a.price > a.high + tol)
        if bad.any():
            gap = json.loads((HERE / "gap.json").read_text())["minute"]["rows"][0]
            assert (c, k) == tuple(gap[:2]) and a[bad].ms.tolist() == [gap[2]]
            assert np.allclose(
                a.loc[bad, ["volume", "turnover"]].values[0],
                np.array(gap[-2:], dtype=float),
                rtol=1e-12,
            )
            a.loc[bad, ["price", "volume"]] = np.nan
        assert (
            (a.open >= a.low)
            & (a.close <= a.high)
            & (a.high >= a.open)
            & (a.low <= a.close)
        ).all()
        yield k, a


def build(c, x):
    d = pd.DataFrame(index=DAYS)
    a = x[(x.coin == c) & (x.kind == "mark")].sort_index()
    f = x[(x.coin == c) & (x.kind == "fund")].sort_index()
    assert a.index.equals(pd.date_range(DAYS[0], periods=len(d) * 24, freq="h"))
    assert f.index.equals(a.index[::8])
    assert (a.open > 0).all() and (a.high >= a.open).all()
    assert np.abs(f.open * 1e8 - np.rint(f.open * 1e8)).max() < 1e-7
    cash = f.open * a.open.loc[f.index]
    d["mark"] = a.open.iloc[16::24].values
    d["f"] = f.open.groupby(f.index.normalize()).sum()
    d["cash"] = cash.groupby(f.index.normalize()).sum()
    d["negative"] = cash.clip(upper=0).groupby(f.index.normalize()).sum()
    d["other"] = d.cash
    for k, u in quotes(c, x):
        field = "spot" if k == "spot" else "perp"
        for h in [17, 18]:
            v = u.reindex(DAYS + timedelta(hours=h))
            d[field + str(h)] = v.price.values
            d[field + "Vol" + str(h)] = v.volume.values
    meta = {
        "hours": len(a),
        "funding": len(f),
        "days": len(d),
        "missing": {
            k: [str(y.date()) for y in d.index[d[k].isna()]]
            for k in d
            if d[k].isna().any()
        },
    }
    return d, a.high, meta


if __name__ == "__main__":
    data = source()
    for coin in COINS:
        print(coin, build(coin, data)[2])
