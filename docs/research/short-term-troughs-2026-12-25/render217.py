"""Portable display with a deterministic example from each group and year."""

import json

import pandas as pd

from audit217 import load
from trough217 import CUT, HERE

# isort: split
from scan import store


def examples():
    f = load()
    out = {}
    picks = f.groupby(["rule", f.date.dt.year]).head(1)
    assert CUT <= pd.Timestamp("2023-11-01")
    r = pd.read_parquet(
        store.market_dir("cn") / "prices.parquet",
        columns=["date", "code", "close_adj", "volume", "is_suspended"],
        filters=[
            ("date", ">=", pd.Timestamp("2008-01-01")),
            ("date", "<", CUT),
            ("code", "in", picks.code.unique().tolist()),
        ],
    )
    ds = pd.DatetimeIndex(
        pd.read_parquet(
            store.market_dir("cn") / "prices.parquet",
            columns=["date"],
            filters=[("date", ">=", pd.Timestamp("2008-01-01")), ("date", "<", CUT)],
        ).date.unique()
    ).sort_values()
    r = r.set_index(["code", "date"])
    for row in picks.itertuples():
        days = ds[row.t - 35 : row.t + 6]
        z = r.loc[row.code].reindex(days)
        assert days[35] == row.date
        c = z.close_adj.where(
            ~z.is_suspended.fillna(True).astype(bool)
            & (z.volume > 0)
            & (z.close_adj > 0)
        )
        pct = c / row.floor * 100
        vol = z.volume.where(c.notna())
        ticks = ([35 - row.a] if row.rule.startswith("3") else []) + [35 - row.b, 34]
        assert abs(pct.iloc[ticks].min() - 100) < 1e-6
        data = {
            "day": str(row.date.date()),
            "code": row.code,
            "net": row.net,
            "breach": row.breach,
            "status": row.status,
            "lows": ticks,
            "qty": [int(vol.iloc[i - 1] + vol.iloc[i]) for i in ticks],
            "close": [None if pd.isna(a) else round(float(a), 4) for a in pct],
            "vol": [None if pd.isna(a) else round(float(a) / 10000, 2) for a in vol],
        }
        out.setdefault(row.rule, {})[str(row.date.year)] = data
    return out


if __name__ == "__main__":
    p = {
        k: json.loads((HERE / (k + ".json")).read_text())
        for k in ["selection", "results", "accounts", "audit"]
    }
    p["examples"] = examples()
    raw = json.dumps(p, allow_nan=False, ensure_ascii=False)
    assert "<" not in raw
    (HERE / "viewer.html").write_text(
        (HERE / "viewer.template").read_text().replace("DATASET", raw)
    )
