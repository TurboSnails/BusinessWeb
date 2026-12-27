"""Align to the later of CNINFO timestamp and attachment date."""

import sys

import pandas as pd
from source329 import HERE, events, source

sys.path.insert(0, str(HERE.parent / "short-term-grants-2026-12-27"))
# isort: split
from study320 import base, lib

__all__ = ["HERE", "base", "lib", "prepare"]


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
