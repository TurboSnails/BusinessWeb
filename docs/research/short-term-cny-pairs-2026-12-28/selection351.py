"""Post-hoc accounting of selection differences, holding matched sector weights fixed."""

import json
import math

import pandas as pd
from panel351 import HERE, KEY, OLD, read


def variance(g, n):
    assert 0 < n <= len(g)
    return 0.0 if n == len(g) else g.var(ddof=1) * (1 - n / len(g)) / n


def main():
    z = read("features")
    old = pd.read_csv(
        OLD / "stocks.csv.gz",
        usecols=KEY + ["code", "six"],
        dtype={"code": str},
        float_precision="round_trip",
    )
    z = z[z.ready & z.covered].merge(old, on=KEY + ["code"], validate="one_to_one")
    p = read("pairs")
    eligible = z.groupby(KEY + ["industry", "group"]).six
    ref = pd.read_csv(HERE / "years.csv").set_index(KEY)
    rows = []
    for key, g in p.groupby(KEY):
        d = {"year": key[0], "holiday": key[1]}
        var = 0.0
        for side in ("mid", "large"):
            avg = 0.0
            for sector, n in g.industry.value_counts().items():
                x = eligible.get_group((*key, sector, side))
                avg += x.mean() * n / len(g)
                var += variance(x, n) * (n / len(g)) ** 2
            d[side + "Full"] = avg
            d[side + "Used"] = g[side + "_six"].mean()
            d[side + "Change"] = d[side + "Used"] - avg
        d["expected"] = d["midFull"] - d["largeFull"]
        d["change"] = d["midChange"] - d["largeChange"]
        d["randomVar"] = var
        assert abs(d["expected"] - ref.loc[key, "unpaired_six"]) < 1e-12
        assert abs(d["expected"] + d["change"] - ref.loc[key, "six"]) < 1e-12
        rows.append(d)
    out = {}
    df = pd.DataFrame(rows)
    df.to_csv(HERE / "selection.csv", index=False)
    for name, g in df.groupby("holiday"):
        out[name] = g.drop(columns=["holiday", "year", "randomVar"]).mean().to_dict()
        out[name]["randomSD"] = math.sqrt(g.randomVar.sum()) / len(g)
    print(out)
    (HERE / "selection.json").write_text(json.dumps(out, indent=2) + "\n")


if __name__ == "__main__":
    main()
