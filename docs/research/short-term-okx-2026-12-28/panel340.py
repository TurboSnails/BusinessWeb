"""Freeze funding prints, mark prices and minute data for the pre-specified windows."""

import hashlib
import json
import sys
from pathlib import Path

import numpy as np
import pandas as pd
from fetch340 import COINS, DAYS, HERE

HOURS = pd.date_range(DAYS[0], periods=len(DAYS) * 24, freq="h")
GZIP = {"method": "gzip", "mtime": 0}


def quotes(raw, c, k, spec, rest):
    x = pd.concat(
        [pd.read_csv(p, engine="c", float_precision="round_trip") for p in raw],
        ignore_index=True,
    )
    assert x.instrument_name.eq(c + "-USDT" + ("-SWAP" if k == "perp" else "")).all()
    day = x.open_time % 86400000
    x = x[
        ((day >= 17 * 3600000) & (day < 17 * 3600000 + 600000))
        | ((day >= 18 * 3600000) & (day < 18 * 3600000 + 300000))
    ].copy()
    x.index = pd.to_datetime(x.open_time, unit="ms")
    x = x.loc[(x.index >= HOURS[0]) & (x.index <= HOURS[-1])].sort_index()
    assert x.index.is_unique and x.confirm.eq(1).all()
    x["qty"] = x.vol * (float(spec["ctVal"]) if k == "perp" else 1)
    ok = x.vol_ccy.notna()
    if k == "perp":
        delta = x.loc[ok & ((x.qty - x.vol_ccy).abs() > 1e-8)]
        assert len(delta) == (75 if c == "ETH" else 0)
        for r in delta.itertuples():
            verify = rest[r.open_time]
            np.testing.assert_allclose(
                [r.open, r.high, r.low, r.close, r.vol, r.qty, r.vol_quote],
                verify,
                rtol=1e-10,
                atol=1e-8,
            )
    ok = x.vol_quote.notna() & (x.qty > 0)
    px = x.vol_quote / x.qty
    bad = ok & ((px < x.low - 0.000001 * x.low) | (px > x.high + 0.000001 * x.high))
    print(c, k, len(x), ok.sum(), bad.sum(), x[bad].index[:3], flush=True)
    assert not bad.any()
    assert (
        (x.high >= x[["open", "close", "low"]].max(axis=1)).all()
        and (x.low <= x[["open", "close"]].min(axis=1)).all()
        and x.low.gt(0).all()
    )
    return x[["open", "high", "low", "close", "qty", "vol_quote"]]


def freeze(cache):
    manifest = json.loads((HERE / "sources.json").read_text())
    for r in manifest:
        assert (
            hashlib.sha256((cache / r["file"]).read_bytes()).hexdigest() == r["sha256"]
        )
    files = [cache / d["file"] for d in manifest]
    rest = {
        int(z[0]): list(map(float, z[1:8]))
        for p in files
        if p.name.startswith("verify-")
        for z in json.loads(p.read_text())["data"]
    }
    (HERE / "verify.json").write_text(json.dumps(rest, indent=1) + "\n")
    meta, marks, minute = {}, {}, {}
    for c in COINS:
        spec = json.loads((cache / (c + "-spec.json")).read_text())["data"][0]
        assert (
            spec["ctValCcy"] == c
            and spec["ctMult"] == "1"
            and float(spec["ctVal"]) == {"BTC": 0.01, "ETH": 0.1}[c]
        )
        rows = [
            row
            for p in files
            if p.name.startswith(c + "-1") and p.suffix == ".json"
            for row in json.loads(p.read_text())["data"]
        ]
        a = pd.DataFrame(
            rows, columns=["ts", "open", "high", "low", "close", "confirm"]
        )
        a.index = pd.to_datetime(a.ts.astype("int64"), unit="ms")
        a = a.sort_index().loc[HOURS[0] : HOURS[-1]]
        print(
            c,
            len(a),
            len(HOURS),
            HOURS.difference(a.index)[:10],
            a.index.duplicated().sum(),
            flush=True,
        )
        assert a.index.equals(HOURS) and a.confirm.eq("1").all()
        a = a[["open", "high", "low", "close"]].astype(float)
        assert (
            (a.high >= a[["open", "close", "low"]].max(axis=1)).all()
            and (a.low <= a[["open", "close"]].min(axis=1)).all()
            and a.low.gt(0).all()
        )
        f = pd.concat(
            [
                pd.read_csv(p, float_precision="round_trip")
                for p in files
                if "fundingrates" in p.name and p.name.startswith((c, "allswap"))
            ]
        )
        f = f[f.instrument_name.eq(c + "-USDT-SWAP")].copy()
        f.index = pd.to_datetime(f.funding_time, unit="ms")
        f = f.sort_index().loc[HOURS[0] : HOURS[-1]]
        print("rates", len(f), HOURS[::8].difference(f.index)[:5], flush=True)
        f["lag"] = (f.index - f.index.floor("8h")).total_seconds()
        print(f.loc[f.lag >= 60, ["lag"]].head(4))
        f.index = f.index.floor("8h")
        assert f.index.equals(HOURS[::8]) and f.funding_rate.notna().all()
        a["rate"] = f.funding_rate
        a["lag"] = f.lag
        api = json.loads((cache / (c + "-recent.json")).read_text())["data"]
        ref = pd.Series(
            {
                pd.to_datetime(int(d["fundingTime"]), unit="ms"): float(
                    d["realizedRate"]
                )
                for d in api
            }
        )
        diff = (ref - a.rate).dropna().abs()
        print("overlap", len(diff), diff.max(), flush=True)
        meta[c] = {
            "spec": {
                k: spec[k]
                for k in [
                    "instId",
                    "ctVal",
                    "ctMult",
                    "ctValCcy",
                    "lotSz",
                    "minSz",
                    "tickSz",
                ]
            },
            "recentN": len(diff),
            "maxDiff": float(diff.max()) if len(diff) else None,
        }
        marks[c] = a
        for k in ["spot", "perp"]:
            minute[c, k] = quotes(
                [
                    p
                    for p in files
                    if p.name.startswith(
                        c + "-USDT" + ("-SWAP" if k == "perp" else "") + "-candlesticks"
                    )
                ],
                c,
                k,
                spec,
                rest,
            )
    pd.concat(marks, names=["coin", "time"]).to_csv(
        HERE / "marks.csv.gz", compression=GZIP
    )
    pd.concat(minute, names=["coin", "kind", "time"]).to_csv(
        HERE / "minutes.csv.gz", compression=GZIP
    )
    (HERE / "meta.json").write_text(json.dumps(meta, indent=2) + "\n")


if __name__ == "__main__":
    freeze(Path(sys.argv[1]))
