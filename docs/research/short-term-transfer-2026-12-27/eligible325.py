"""Only select the files to retrieve. No future returns."""

import sys

import numpy as np
import pandas as pd
from source325 import HERE, events, source

sys.path.insert(0, str(HERE.parent / "short-term-grants-2026-12-27"))
# isort: split
from study320 import base, lib


def prepare(m):
    raw, stats = source()
    z = events(raw, m.days)
    stats["distinct"] = len(z)
    z["j"] = m.codes.get_indexer(z.code)
    z = z[z.j >= 0].copy()
    z["buy"] = m.days[z.t + 1]
    z["weekend"] = z.date != z.day
    z["midnight"] = z.stamp.str[11:19] == "00:00:00"
    z["pathGap"] = (
        pd.to_datetime(z.path.str.split("/").str[1]) - pd.to_datetime(z.stamp.str[:10])
    ).dt.days
    assert (
        (z.day >= z.date).all()
        and (m.days[z.t - 1] < z.date).all()
        and z.t.max() + 32 <= m.last
    )
    return z, stats


if __name__ == "__main__":
    assert lib.CUT <= pd.Timestamp("2023-11-01")
    m = lib.Market()
    z, stats = prepare(m)
    print(stats, flush=True)
    v, _ = base.raw_tape(m)
    t, j = z.t.to_numpy(), z.j.to_numpy()
    z = z[
        ~z.mixed
        & m.pool[t, j]
        & np.isfinite(v[t, j])
        & np.isfinite(v[t - 1, j])
        & (m.c[t - 1, j] > 0)
    ]
    print(z.kind.value_counts(), flush=True)
    z[["id", "kind", "code", "path", "title", "date"]].to_csv(
        HERE / "eligible.csv.gz",
        index=False,
        compression={"method": "gzip", "mtime": 0},
    )
