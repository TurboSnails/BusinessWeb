"""Six-session style decomposition on a point-in-time universe."""

import gzip
import json
import sys
from pathlib import Path

import numpy as np
import pandas as pd

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
sys.path.insert(0, str(ROOT / "research-py"))
from factorlab import store

CAL = HERE.parent / "calendar-cn-2026-11-30/inputs.json"
ETF = HERE.parent / "short-term-cny-cross-2026-12-25/results.json"
STEPS = ["six", "before", "gap", "post"]


def windows(days):
    cny = json.loads(CAL.read_text())["cny"]["dates"]
    for d in cny:
        y = int(d[:4])
        if not 2006 <= y <= 2023:
            continue
        for k, h in [("cny", d), ("oct", str(y) + "-10-01")]:
            t = days.searchsorted(h)
            assert days[t - 1] < pd.Timestamp(h) < days[t] and t + 2 < len(days)
            yield y, k, t - 5, t - 4, t - 1, t, t + 2


def rank_panel():
    cut = min(pd.Timestamp("2023-11-01"), store.lockbox_start("cn"))
    cols = [
        "date",
        "code",
        "open_adj",
        "close_adj",
        "volume",
        "is_suspended",
        "is_st",
        "mcap_float",
        "industry",
    ]
    z = pd.read_parquet(
        store.market_dir("cn") / "prices.parquet",
        columns=cols,
        filters=[("date", ">=", pd.Timestamp("2005-01-01")), ("date", "<", cut)],
    )
    days = pd.DatetimeIndex(sorted(z.date.unique()))
    assert days[-1] < cut and not z.duplicated(["date", "code"]).any()
    valid = (z.volume > 0) & (z.open_adj > 0) & (z.close_adj > 0) & z.is_suspended.eq(False)
    z = z[valid].sort_values(["date", "code"]).copy()
    z["sessions"] = z.groupby("code").cumcount() + 1
    z["ok"] = z.is_st.eq(False) & (z.sessions >= 120) & (z.mcap_float > 0)
    out = []
    for y, k, t, a, b, c, d in windows(days):
        f = (
            z[(z.date == days[t]) & z.ok]
            .sort_values(["mcap_float", "code"], ascending=[False, True])
            .iloc[:800]
            .copy()
        )
        if len(f) != 800:
            raise ValueError((y, k, "insufficient stocks", len(f)))
        f["year"] = y
        f["holiday"] = k
        f["rank"] = np.arange(1, 801)
        f["group"] = np.where(f["rank"] <= 300, "large", "mid")
        f["pick"] = days[t]
        for key, idx in zip(["start", "last", "resume", "end"], [a, b, c, d], strict=True):
            f[key] = days[idx]
        out.append(
            f[
                [
                    "year",
                    "holiday",
                    "pick",
                    "start",
                    "last",
                    "resume",
                    "end",
                    "code",
                    "rank",
                    "group",
                    "mcap_float",
                    "industry",
                ]
            ]
        )
    p = pd.concat(out, ignore_index=True)
    prices = z.set_index(["date", "code"])[["open_adj", "close_adj"]].sort_index()
    return p, prices, days


def panel():
    f, prices, cal = rank_panel()
    c = prices.close_adj.unstack().reindex(cal).ffill()
    i = c.columns.get_indexer(f.code)
    assert i.min() >= 0
    for d, label in [("start", "a"), ("last", "b"), ("resume", "c"), ("end", "d")]:
        idx = pd.MultiIndex.from_arrays([f[d], f.code])
        use = "open_adj" if d == "resume" else "close_adj"
        q = prices[use].reindex(idx).to_numpy()
        f[label + "_missing"] = ~np.isfinite(q)
        close = c.to_numpy()[cal.get_indexer(f[d]) - int(d == "resume"), i]
        f[label] = np.where(np.isfinite(q), q, close)
        assert (f[label] > 0).all()
    f["complete"] = ~f[["a_missing", "b_missing", "c_missing", "d_missing"]].any(axis=1)
    f["six"] = f.d / f.a - 1
    f["before"] = f.b / f.a - 1
    f["gap"] = f.c / f.b - 1
    f["post"] = f.d / f.c - 1
    assert np.allclose((1 + f.before) * (1 + f.gap) * (1 + f.post), 1 + f.six)
    return f


def main():
    f = panel()
    print(f.groupby("holiday")[["complete", "a_missing", "b_missing", "c_missing", "d_missing"]].sum())
    raw = f.to_csv(index=False).encode()
    (HERE / "stocks.csv.gz").write_bytes(gzip.compress(raw, mtime=0))


if __name__ == "__main__":
    main()
