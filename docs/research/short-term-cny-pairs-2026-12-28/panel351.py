"""Freeze same-industry pairs using only inputs observable by the selection close."""

import gzip
import sys
from pathlib import Path

import numpy as np
import pandas as pd
from scipy.optimize import linear_sum_assignment

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
OLD = HERE.parent / "short-term-cny-industry-2026-12-25"
sys.path.insert(0, str(ROOT / "research-py"))
from factorlab import store

CUT = min(pd.Timestamp("2023-11-01"), store.lockbox_start("cn"))
FEATURES = ["prior", "risk", "turn"]
RANKS = [k + "Rank" for k in FEATURES]
KEY = ["year", "holiday"]
DATES = ["pick", "start", "last", "resume", "end"]
META = [*KEY, *DATES, "code", "group", "industry"]


def write(d, key):
    (HERE / (key + ".csv.gz")).write_bytes(
        gzip.compress(d.to_csv(index=False).encode(), mtime=0)
    )


def read(name):
    return pd.read_csv(
        HERE / (name + ".csv.gz"),
        dtype={"code": str, "mid": str, "large": str},
        float_precision="round_trip",
    )


def daily(meta):
    path = store.market_dir("cn") / "prices.parquet"
    filters = [("date", ">=", pd.Timestamp("2005-01-01")), ("date", "<", CUT)]
    days = pd.DatetimeIndex(
        pd.read_parquet(path, filters=filters, columns=["date"]).date.unique()
    ).sort_values()
    assert days[-1] < CUT
    selected = days.get_indexer(meta.pick.unique())
    assert selected.min() >= 20 and selected.max() + 7 < len(days)
    dates = days[np.unique(selected[:, None] + np.arange(-20, 8))]
    cols = [
        "date",
        "code",
        "volume",
        "open_adj",
        "close_adj",
        "amount",
        "mcap_float",
        "is_suspended",
    ]
    bars = pd.read_parquet(
        path, columns=cols, filters=[*filters, ("date", "in", list(dates))]
    )
    assert bars.date.max() < CUT and not bars.duplicated(["date", "code"]).any()
    bars["traded"] = (bars.volume.gt(0) & bars.is_suspended.eq(False)).fillna(False)
    return days, bars.set_index(["date", "code"]).sort_index()


def historical(meta, history):
    a = history.reset_index().sort_values(["code", "date"])
    assert a.date.max() == meta.pick.iloc[0] and a.date.nunique() == 21
    valid = a.traded & a[["close_adj", "amount", "mcap_float"]].gt(0).fillna(False).all(
        axis=1
    )
    a = a.loc[
        a.code.isin(a[valid].groupby("code").size().loc[lambda v: v == 21].index)
    ].copy()
    a["ret"] = a.groupby("code").close_adj.pct_change(fill_method=None)
    a["turn"] = a.amount / a.mcap_float
    last = a.groupby("code").tail(20).groupby("code")
    groups = a.groupby("code")
    features = pd.DataFrame(
        {
            "prior": groups.close_adj.last() / groups.close_adj.first() - 1,
            "risk": last.ret.std(ddof=1),
            "turn": last.turn.median(),
            "volBase": last.volume.median(),
        }
    )
    assert np.isfinite(features).all().all() and features.volBase.gt(0).all()
    features[RANKS] = features[FEATURES].rank(method="average", pct=True)
    out = meta.join(features, on="code")
    size = out.groupby(["industry", "group"]).size().unstack(fill_value=0)
    out["covered"] = out.industry.isin(size.index[size.min(axis=1) >= 3])
    out["ready"] = out.prior.notna()
    return out


def pair_industry(g):
    m = g[g.group == "mid"].sort_values("code")
    b = g[g.group == "large"].sort_values("code")
    if m.empty or b.empty:
        return []
    dif = (
        m[RANKS].to_numpy(dtype=float)[:, None, :]
        - b[RANKS].to_numpy(dtype=float)[None, :, :]
    )
    loss = np.sum(dif**2, axis=2)
    # One extra pair beats every possible reduction of cost elsewhere.
    price = len(m) + 1
    costs = np.where(np.abs(dif).max(axis=2) <= 0.2 + 1e-12, loss, 2 * price)
    i, j = linear_sum_assignment(
        np.column_stack([costs, np.full((len(m), len(m)), price)])
    )
    return [
        (m.code.iloc[r], b.code.iloc[c], loss[r, c])
        for r, c in zip(i, j, strict=True)
        if c < len(b)
    ]


def match(p):
    links = []
    for (y, h, industry), g in p[p.covered & p.ready].groupby([*KEY, "industry"]):
        for mid, big, cost in pair_industry(g):
            links.append(
                {
                    "year": y,
                    "holiday": h,
                    "industry": industry,
                    "mid": mid,
                    "large": big,
                    "distance2": cost,
                }
            )
    return pd.DataFrame(links)


def main():
    meta = pd.read_csv(
        OLD / "stocks.csv.gz", usecols=META, dtype={"code": str}, parse_dates=DATES
    )
    days, bars = daily(meta)
    panels = []
    for _, g in meta.groupby(KEY):
        i = days.get_loc(g.pick.iloc[0])
        assert g[DATES].nunique().eq(1).all()
        assert list(days[[i, i + 1, i + 4, i + 5, i + 7]]) == g[DATES].iloc[0].tolist()
        keys = pd.MultiIndex.from_product(
            [days[i - 20 : i + 1], g.code], names=["date", "code"]
        )
        panels.append(historical(g, bars.reindex(keys)))
    panel = pd.concat(panels, ignore_index=True)
    assert len(panel) == 28800
    links = match(panel)
    write(panel, "features")
    write(links, "links")
    print(len(links), panel.ready.sum(), links.groupby(KEY).size().describe())
    # Add the post-selection bars only after the pairs are fixed.
    volumes = []
    for _, g in panel.groupby(KEY):
        i = days.get_loc(g.pick.iloc[0])
        keys = pd.MultiIndex.from_product(
            [days[i + 2 : i + 8], g.code], names=["date", "code"]
        )
        b = bars.reindex(keys)
        v = (
            b.volume.where(b.traded.fillna(False), 0.0)
            .to_numpy(dtype=float)
            .reshape(6, -1)
        )
        volumes.append(
            g[KEY + ["code"]].assign(
                preVolume=v[:3].mean(axis=0), postVolume=v[3:].mean(axis=0)
            )
        )
    write(pd.concat(volumes, ignore_index=True), "volume")


if __name__ == "__main__":
    main()
