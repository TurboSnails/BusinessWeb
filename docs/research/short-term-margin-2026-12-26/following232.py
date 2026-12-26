"""Descriptive follow-up across both exchanges using existing month ends."""

import json

import numpy as np
import pandas as pd

from margin232 import HERE, doubled, nearest
from stats232 import patterns


def main():
    a = pd.read_csv(
        HERE / "panel.csv.gz", dtype={"code": str}, float_precision="round_trip"
    )
    b = pd.read_csv(HERE / "inputs.csv.gz", dtype={"code": str})
    b["month"] = (pd.PeriodIndex(b.date, freq="M") - 1).astype(str)
    frame = a.join(
        b.set_index(["month", "code"]).balance.rename("future"), on=["month", "code"]
    )
    rows = []
    for (venue, month), z in frame.groupby(["venue", "month"]):
        assert z.code.is_monotonic_increasing
        x = doubled(z[["size", "adv", "r20", "r1"]])
        mask = z.future.notna()
        for k in [0, 2]:
            hit = np.flatnonzero(mask & (z[f"pattern{k}"] == 1))
            other = np.flatnonzero(mask & (z[f"pattern{k}"] == 0))
            if not len(hit) or len(other) < 5:
                continue
            match = np.array([nearest(x, h, other) for h in hit])
            row = {
                "venue": venue,
                "month": month,
                "pattern": "P" + str(k),
                "hits": len(hit),
                "others": len(other),
            }
            for label, ix in [("hit", hit), ("A", match), ("B", other)]:
                row["next_" + label] = (z.future > z.balance).values[ix].mean()
            rows.append(row)
    f = pd.DataFrame(rows)
    f.to_csv(HERE / "following.csv", index=False)
    res = patterns(f, ["next"])
    (HERE / "following.json").write_text(
        json.dumps(res, indent=2, allow_nan=False, default=float) + "\n"
    )
    for k, data in res.items():
        for g, t in data.items():
            print(
                k,
                g,
                t["hits"],
                t["next"]["n"],
                *[round(t["next"][h] * 100, 3) for h in ("hit", "A", "diffA", "diffB")],
            )


if __name__ == "__main__":
    main()
