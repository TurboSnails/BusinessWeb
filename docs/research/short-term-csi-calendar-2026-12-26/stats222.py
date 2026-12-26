"""Batch means, year sign flips and locked screens for the two ETF rules."""

import gzip
import json
import sys

import pandas as pd

from windows222 import HERE, MAIN, PRIOR, save

sys.path.insert(0, str(PRIOR))
# isort: split
from stats221 import holm, sign_test

BEST = ["2016-05-31", "2022-05-30"]


def windows():
    return pd.read_csv(
        HERE / "windows.csv", dtype={"code": str}, float_precision="round_trip"
    )


def describe(x):
    return {
        "n": len(x),
        "net": x.net.mean(),
        "A": (x.net - x.A).mean(),
        "B": (x.net - x.B).mean(),
        "other": (x.net - x.other).mean(),
        "wins": int((x.net > 0).sum()),
    }


def analyze(x, account):
    assert len(x) == 27 and not x.announced.duplicated().any()
    z = x.set_index("announced")
    groups = {k: describe(a) for k, a in x.groupby("period")}
    groups.update(
        pre=describe(x[x.announced < "2020"]),
        post=describe(x[x.announced >= "2020"]),
        drop=describe(x[~x.entry.isin(BEST)]),
    )

    def compare(k):
        d = z.net - z[k]
        return {
            **sign_test(d),
            "gross": z[k].mean(),
            "same": (z.net - z[k + "_net"]).mean(),
            "wins": int((d > 0).sum()),
            "trim": d.sort_values().iloc[:-2].mean(),
            "double": (z.double - z[k]).mean(),
            "late": (z.late - z["late_" + k]).mean(),
        }

    out = describe(x)
    c = {k: compare(k) for k in "AB"}
    details = ["gross", "double", "late", "day", "night", "later", "gap", "fee"]
    out.update(x[details].mean().to_dict())
    out.update(
        tests=c,
        groups=groups,
        trim=z.net.sort_values().iloc[:-2].mean(),
        p=max(v["p"] for v in c.values()),
        account=account,
        median=x.net.median(),
        market=x.other.mean(),
        dates=len(x),
    )
    assert groups["later"]["n"] == 6
    out["screen"] = bool(
        out["n"] >= 24
        and out["net"] > 0
        and account["nav"] > 1e6
        and not account["open"]
        and groups["later"]["net"] > 0
        and all(
            out[k] >= 0.005
            and v["wins"] * 3 >= 2 * len(z)
            and min(
                v["trim"],
                v["late"],
                v["double"],
                *(groups[g][k] for g in ("pre", "post", "drop", "later")),
            )
            > 0
            for k, v in c.items()
        )
    )
    return out


def main():
    f = windows()
    books = json.loads(gzip.decompress((HERE / "accounts.json.gz").read_bytes()))[
        "funds"
    ]
    results = {k: analyze(f[f.code == k], books[k]["summary"]) for k in MAIN}
    for k, p in holm({k: v["p"] for k, v in results.items()}).items():
        a = results[k]
        a.update(holm=p, watch=bool(p <= 0.05 and a["screen"]))
    save("results.json", {"tests": results})


if __name__ == "__main__":
    main()
