"""Reconcile 8h funding and hourly marks and construct the daily observation panel."""

import json
from datetime import timedelta

import pandas as pd

from fetch300 import COINS, HERE
from repair300 import raw

OLD = HERE.parents[2] / "data-raw/crypto-trend/raw"
DAYS = pd.date_range("2020-03-01", "2026-11-30")
HOURS = pd.date_range(DAYS[0], periods=24 * len(DAYS), freq="h")


def read(coin, frame):
    x = frame[frame.coin == coin]
    marks = x[x.kind == "mark"].set_index("ts")[["a", "b"]].sort_index()
    repaired = 0
    for r in json.loads((HERE / "repairs.json").read_text()):
        if "/" + coin + "USDT/" not in r["url"]:
            continue
        z = pd.DataFrame(r["hours"], columns=["ts", "a", "b"])
        z["ts"] = pd.to_datetime(z.ts, unit="ms")
        z = z.set_index("ts")
        assert not len(marks.index.intersection(z.index))
        repaired += len(z)
        marks = pd.concat([marks, z]).sort_index()
    assert (
        marks.index.equals(HOURS) and (marks.b >= marks.a).all() and (marks.a > 0).all()
    )
    f = x[x.kind == "rate"].set_index("ts").sort_index()
    assert f.a.eq(8).all()
    skew = abs(f.index - f.index.round("8h")).max().total_seconds()
    assert skew < 60
    f.index = f.index.round("8h")
    assert f.index.equals(HOURS[::8])
    f = f.copy()
    f["mark"] = marks.a.reindex(f.index)
    old = [
        row
        for p in sorted(OLD.glob(f"funding-{coin.lower()}usdt-*.json"))
        for row in json.loads(p.read_text())
    ]
    old = pd.DataFrame(old)
    old.index = pd.to_datetime(old.fundingTime, unit="ms").dt.round("8h")
    old = old[~old.index.duplicated()].reindex(f.index)
    diff = old.fundingRate.astype(float) - f.b
    official = pd.to_numeric(old.markPrice, errors="coerce").where(lambda v: v > 0)
    rel = official / f["mark"] - 1
    stat = {
        "hours": len(marks),
        "repaired": repaired,
        "settlements": len(f),
        "maxSkewSec": skew,
        "oldOverlap": int(diff.count()),
        "rateDiffs": int((diff.abs() > 1e-12).sum()),
        "official": int(rel.count()),
        "markDiffMaxBp": float(rel.abs().max() * 1e4),
        "markDiffMeanAbsBp": float(rel.abs().mean() * 1e4),
    }
    f["cash"] = f.b * f["mark"]
    f["other"] = f.b * official.fillna(f["mark"])
    d = pd.DataFrame(index=DAYS)
    d["mark"] = f["mark"].iloc[2::3].values
    d["f"] = f.b.groupby(f.index.normalize()).sum()
    for k in ["cash", "other"]:
        d[k] = f[k].groupby(f.index.normalize()).sum()
    d["negative"] = f.cash.clip(upper=0).groupby(f.index.normalize()).sum()
    for k in ["spot", "perp"]:
        z = x[x.kind == k].set_index("ts").sort_index()
        for hour in [17, 18]:
            u = z.reindex(DAYS + timedelta(seconds=3600 * hour))
            d[k + str(hour)] = (u.b / u.a.where(u.a > 0)).values
            d[k + "Vol" + str(hour)] = u.a.values
    stat["missingPrices"] = {
        k: [str(i.date()) for i in d.index[d[k].isna()]] for k in d if d[k].isna().any()
    }
    return d, marks.b, stat


if __name__ == "__main__":
    frame = raw()
    for c in COINS:
        print(c, read(c, frame)[2])
