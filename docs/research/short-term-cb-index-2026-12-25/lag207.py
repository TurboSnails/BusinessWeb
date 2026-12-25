"""First observed appearance on five selected dates. Not the first actual purchase."""

import itertools
import sys
from concurrent.futures import ThreadPoolExecutor

import pandas as pd

from pcf207 import CACHE, HERE, days, one, read, rolls, write
from stats207 import events


def fetch():
    ds = days()
    dates = [ds[i + n] for i in rolls(ds)[:-1] for n in [1, 5]]
    CACHE.mkdir(exist_ok=True)
    with ThreadPoolExecutor(3) as p:
        out = dict(p.map(one, dates))
    assert len(out) == 156 and all(out.values())
    write(HERE / "extra.json.gz", out)


def main():
    ds = days()
    extra = read(HERE / "extra.json.gz")
    x = read(HERE / "pcf.json.gz") | extra
    assert len(x) == 314 and all(x.values())
    changes = pd.read_csv(HERE / "changes.csv", dtype={"code": str})
    t = events()
    t = t[t.rule.eq("M1P")].copy()
    t["excess"] = t.net - t.B_gross
    z = t.groupby("month")[["net", "excess"]].mean()
    rows = []
    indices = rolls(ds)
    for i, j in itertools.pairwise(indices):
        d = ds[i]
        for k in changes.loc[changes.age.eq(1) & changes.roll.eq(d), "code"]:
            marks = {
                tag: (k in x[ds[u]]["basket"] if x[ds[u]] else None)
                for tag, u in zip(
                    ["prev", "D", "D1", "D5", "last"], [i - 1, i, i + 1, i + 5, j - 1]
                )
            }
            seen = next((h for h, f in marks.items() if f), "none")
            rows.append(dict(roll=d, code=k, first=seen, **marks))
    f = pd.DataFrame(rows)
    f.to_csv(HERE / "lag.csv", index=False)
    print(
        len(extra),
        sum(bool(v) for v in extra.values()),
        pd.crosstab(f.roll.str[:4], f["first"]),
    )
    summary = {}
    for yr, g in f.groupby(f.roll.str[:4]):
        summary[yr] = dict(
            n=len(g),
            counts=g["first"].value_counts().to_dict(),
            **z[z.index.str.startswith(yr)].mean().to_dict(),
        )
    write(HERE / "lag.json", summary)


if __name__ == "__main__":
    if "--fetch" in sys.argv:
        fetch()
    main()
