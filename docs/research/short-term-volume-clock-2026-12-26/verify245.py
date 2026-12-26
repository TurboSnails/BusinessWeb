"""Reconcile all scheduled trades with a separate account loop from L-242."""

import json

import numpy as np
import pandas as pd

from volume245 import HERE, PREV, lib

# isort: split
from book242 import account


def main():
    assert lib.CUT <= pd.Timestamp("2023-11-01")
    m = lib.Market()
    assert m.days.max() < lib.CUT
    read = lambda p: pd.read_csv(p, dtype={"code": str}, float_precision="round_trip")
    s = read(HERE / "signals.csv.gz")
    raw = read(PREV / "events.csv.gz").merge(s, on=["code", "day"], validate="m:1")
    fills = read(HERE / "fills.csv.gz")
    paths = read(HERE / "paths.csv.gz")
    out = json.loads((HERE / "results.json").read_text())
    for key, stats in out["accounts"].items():
        g = raw[raw.book == key[0]].copy()
        g["skip"] = False if key[1] == "O" else g[key[1]] <= 0
        q = {(r.t + 1, r.j): (r.op, r.ref) for r in g.itertuples()}
        result, tape = account(m, g, q, veto=True)
        assert abs(stats["nav"] - result["end"]) < 1e-6
        p = paths[paths.rule == key]
        old = pd.DataFrame(tape["path"], columns=["date", "cash", "exposure", "nav"])
        match = old[old.date >= p.date.iloc[0]]
        assert match.date.tolist() == p.date.tolist()
        np.testing.assert_allclose(
            match.iloc[:, 1:], p[["cash", "exposure", "nav"]], rtol=0, atol=1e-6
        )
        records = fills[fills.rule == key]
        for b, a in zip(records.itertuples(), tape["trades"], strict=True):
            assert [b.code, b.buy, b.sell, b.qty] == a[1:5]
            np.testing.assert_allclose([b.paid, b.received], a[-2:], rtol=0, atol=1e-6)
        print(key, len(records), len(p))


if __name__ == "__main__":
    main()
