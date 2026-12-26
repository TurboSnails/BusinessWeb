"""Record the daily marked values of original fills, no change to entry rules."""

import sys
from pathlib import Path

import numpy as np
import pandas as pd

HERE = Path(__file__).resolve().parent
OLD = HERE.parent / "short-term-entry-clock-2026-12-26"
sys.path.insert(0, str(OLD))
from tape243 import lib


def read(name, base=OLD):
    return pd.read_csv(
        base / (name + ".csv.gz"), dtype={"code": str}, float_precision="round_trip"
    )


def write(x, name):
    x.to_csv(
        HERE / (name + ".csv.gz"),
        index=False,
        compression={"method": "gzip", "mtime": 0},
    )


def main():
    assert lib.CUT <= pd.Timestamp("2023-11-01")
    m = lib.Market()
    assert m.days.max() < lib.CUT
    f = read("fills")
    e = read("events").drop_duplicates(["code", "buy"]).set_index(["code", "buy"])
    p = read("paths")
    dates = pd.DatetimeIndex(p.loc[p.rule == "GN", "date"])
    offset = m.days.get_loc(dates[0])
    assert m.days[offset : offset + len(dates)].equals(dates)
    rows = []
    for r in f.itertuples():
        if r.rule.endswith("O"):
            continue
        x = e.loc[r.code, r.buy]
        i, j = x.t + 1, x.j
        end = m.days.get_loc(r.sell)
        assert (
            m.days[i] == pd.Timestamp(r.buy)
            and m.codes[j] == r.code
            and end == m.next_sell[i + 10, j]
        )
        units = r.qty * x.op / m.o[i, j]
        value = units * m.close_ff[i:end, j]
        assert np.isfinite(value).all() and (value > 0).all()
        for t, v in enumerate(value, start=i - offset):
            rows.append((r.Index, t, v))
    write(pd.DataFrame(rows, columns=["fill", "index", "mark"]), "marks")


if __name__ == "__main__":
    main()
