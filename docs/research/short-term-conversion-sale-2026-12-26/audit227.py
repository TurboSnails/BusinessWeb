"""Separate fill sensitivity from absolute returns on the no-conversion stress path."""

import numpy as np
import pandas as pd

from convert227 import HERE, read, write
from stats227 import infer


def main():
    f = pd.read_csv(HERE / "events.csv", dtype={"code": str})
    out = {}
    for key, z in f.groupby("rule"):
        b = z.groupby("entry").fail.mean()
        matched = z[z.converted]
        difference = (matched.net - matched.fail).groupby(matched.entry).mean()
        out[key] = {
            "fail_annual": b.groupby(b.index.str[:4]).mean().to_dict(),
            "fail_trim": b.nsmallest(len(b) - 10).mean(),
            "fail_description": infer(b),
            "converted_only_difference": difference.mean(),
            "term_reason": {"missing": 0, "changed": 0},
        }
    from convert227 import m

    snap = read(m.SNAP)
    for r in f[f.status == "terms"].itertuples():
        z = snap["cb_daily_cols"][r.code]
        p = {
            snap["dates"][i]: v
            for i, v in zip(np.cumsum(z["d"]), m.unpack(z["p"]), strict=True)
        }.get(r.entry)
        assert p != r.cp
        out[r.rule]["term_reason"]["changed" if p else "missing"] += 1
    write(HERE / "audit.json", out)


if __name__ == "__main__":
    main()
