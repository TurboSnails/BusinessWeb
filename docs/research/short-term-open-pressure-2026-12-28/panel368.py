"""Rebuild the order universe from L-367's pinned pre-lockbox EQ reports."""

import csv
import hashlib
import json
import sys
from pathlib import Path

import pandas as pd

HERE = Path(__file__).resolve().parent
SOURCE = HERE.parent / "short-term-volume-delivery-2026-12-28"
sys.path.insert(0, str(SOURCE))
from download367 import ROOT


def build():
    meta = json.loads((SOURCE / "sources.json").read_text())
    dates = meta["calendar"]
    f = pd.read_parquet(SOURCE / "features.parquet", columns=["i", "code"])
    raw = pd.read_parquet(ROOT / "raw.parquet")
    vol = (
        (raw.turnover.unstack().reindex(dates) * 100)
        .round()
        .shift(1)
        .rolling(20)
        .median()
    )
    codes = f.code
    keys = pd.MultiIndex.from_arrays([[dates[i] for i in f.i], codes])
    f["prev"] = (raw.close.reindex(keys) * 100).round().to_numpy()
    f["liquidity"] = vol.to_numpy()[f.i.to_numpy(), vol.columns.get_indexer(codes)]
    assert not f.isna().any().any()
    f = f[
        (f.prev >= 10000) & ~codes.str.contains("ETF|BEES|NIFTY|SETFGOLD")
    ].sort_values(["i", "liquidity", "code"], ascending=[True, False, True])
    f["rank"] = 1 + f.groupby("i").cumcount()
    f = f[f["rank"] <= 100].copy().reset_index(drop=True)
    assert f.groupby("i").size().min() == 100 and f.i.nunique() == 862
    f["day"] = [dates[i + 1] for i in f.i]
    for col in ["open", "high", "low", "close", "last"]:
        f[col] = (
            (
                raw[col].reindex(pd.MultiIndex.from_frame(f[["day", "code"]])).fillna(0)
                * 100
            )
            .round()
            .to_numpy()
        )
    prior = []
    for day, g in f.groupby("day", sort=True):
        name = meta["files"][day][0]
        p = ROOT / "raw" / name
        if p.name.endswith("2022-08-08.csv"):
            p = ROOT / name
        with p.open() as h:
            rows = csv.reader(h, skipinitialspace=True)
            next(rows)
            pc = {
                r[0].strip(): round(float(r[3]) * 100)
                for r in rows
                if r and r[1].strip() == "EQ"
            }
        prior.extend(pc.get(c, 0) for c in g.code)
    f["reference"] = prior
    f = f.drop(columns=["liquidity"])
    for key in ["prev", "open", "low", "high", "close", "last", "rank", "reference"]:
        f[key] = f[key].astype("int64")
    f.to_parquet(
        HERE / "orders.parquet", compression="zstd", compression_level=8, index=False
    )
    summary = {
        p: hashlib.sha256((SOURCE / p).read_bytes()).hexdigest()
        for p in ("features.parquet", "sources.json")
    }
    (HERE / "inputs.json").write_text(json.dumps(summary, indent=2) + "\n")
    print(
        f.shape,
        f.day.min(),
        f.day.max(),
        f.code.nunique(),
        (f.open == 0).sum(),
        ((f.reference != f.prev) & (f.open > 0)).sum(),
        (f["last"] == 0).sum(),
    )


if __name__ == "__main__":
    build()
