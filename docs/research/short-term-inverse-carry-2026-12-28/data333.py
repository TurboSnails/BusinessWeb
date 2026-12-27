"""Assemble the two independent calendar segments with audited quote counts."""

import gzip
import json
from datetime import timedelta

import numpy as np
import pandas as pd
from fetch333 import FACE, HERE
from repair333 import COLS, DAYS, missing, raw

CANCEL = pd.Timestamp("2026-06-30 08:00")
PERIODS = {"main": DAYS[DAYS < "2026-06-30"], "post": DAYS[DAYS > "2026-06-30"]}
TIMES = {
    "normal": (1015, 1025, 1030, 1030, 1035),
    "delay": (1075, 1085, 1090, 1090, 1095),
    "wider": (1015, 1025, 1050, 1035, 1050),
    "simultaneous": (1015, 1030, 1030, 1030, 1030),
}


def panel():
    x = raw()
    fixes = json.loads((HERE / "repairs.json").read_text())
    y = pd.DataFrame([r for item in fixes for r in item["recovered"]], columns=COLS)
    y["ms"] = y.ms.astype("int64")
    y["ts"] = pd.to_datetime(y.ms, unit="ms")
    for k in ["a", "b", "c"]:
        y[k] = y[k].astype(float)
    z = pd.concat([x, y], ignore_index=True)
    assert not z.duplicated(["coin", "kind", "ts"]).any()
    gaps = missing(z)
    assert set(gaps) == {(c, "spot", "2020-12-21") for c in FACE} and all(
        len(g) == 7 for g in gaps.values()
    )
    return z


def data(z, c):
    v = z[z.coin == c]
    m = v[v.kind == "mark"].set_index("ts").sort_index()
    assert (m.a <= m.b).all() and (m.a >= m.c).all() and (m.c > 0).all()
    groups = json.loads(gzip.decompress((HERE / "rates.json.gz").read_bytes()))
    rates = pd.DataFrame(
        [
            r
            for block in groups
            for page in block
            for r in page["rows"]
            if r["symbol"] == c + "USD_PERP"
        ]
    )
    stamp = pd.to_datetime(rates.fundingTime, unit="ms")
    rates.index = stamp.dt.round("8h")
    skew = (stamp - stamp.dt.round("8h")).abs().max().total_seconds()
    assert skew < 60 and rates.index.equals(m.index[::8].difference([CANCEL]))
    price = pd.to_numeric(rates.markPrice, errors="coerce")
    official = price.where(price > 0)
    rates["mark"] = official.fillna(m.a)
    rates["ticks"] = np.rint(rates.fundingRate.astype(float) * 1e8).astype("int64")
    rates["flow"] = rates.ticks / 1e8 / rates["mark"]
    rates["neg"] = rates.flow.clip(upper=0)
    rates["proxy"] = rates.ticks / 1e8 / m.a
    d = rates.groupby(rates.index.normalize())[["ticks", "flow", "neg", "proxy"]].sum()
    assert d.index.equals(DAYS)
    for kind in ("spot", "perp"):
        f = v[v.kind == kind].set_index("ts")
        for minute in sorted({minute for row in TIMES.values() for minute in row}):
            a = f.reindex(DAYS + timedelta(minutes=minute))
            assert ((a.a > 0) & (a.b > 0) & (a.c > 0) | a.a.isna()).all()
            d[kind + str(minute)] = (
                a.b / a.a if kind == "spot" else FACE[c] * a.a / a.b
            ).to_numpy()
            d[kind + "Vol" + str(minute)] = a.a.to_numpy()
    stats = {
        "hours": len(m),
        "payments": len(rates),
        "skew": skew,
        "official": int(official.notna().sum()),
        "worstProxyBp": float(((official / m.a - 1).abs() * 1e4).max()),
    }
    return d, m, stats


def windows(d, m, days, mode):
    ref, buy, short, cover, sell = TIMES[mode]
    ix = days[:-10]
    w = pd.DataFrame(index=ix)
    w["ticks"] = d.ticks.loc[ix]
    w["active"] = w.ticks > 36000
    for label, k, i, lag in [
        ("ref", "perp", ref, 0),
        ("S", "spot", buy, 0),
        ("F", "perp", short, 0),
        ("F1", "perp", cover, 10),
        ("S1", "spot", sell, 10),
    ]:
        w[label] = d[k + str(i)].shift(-lag)
        if label != "ref":
            w[label + "Vol"] = d[k + "Vol" + str(i)].shift(-lag)
    w["fallback"] = d["spot1095"].shift(-10)
    w["fallbackVol"] = d["spotVol1095"].shift(-10)
    for col in ("flow", "neg", "proxy"):
        w[col] = d[col].rolling(10).sum().shift(-10)
    for col, k in [("high", "b"), ("low", "c")]:
        roll = m[k].rolling(241)
        v = roll.max() if col == "high" else roll.min()
        w[col] = v.shift(-240).reindex(ix + timedelta(hours=short // 60)).values
    assert w.drop(columns=["S", "S1", "SVol", "S1Vol"]).notna().all().all()
    return w


if __name__ == "__main__":
    z = panel()
    for c in FACE:
        d, m, s = data(z, c)
        print(c, s)
        for k, days in PERIODS.items():
            w = windows(d, m, days, "normal")
            print(
                k, len(w), int(w.active.sum()), w[w.isna().any(axis=1)].active.to_dict()
            )
