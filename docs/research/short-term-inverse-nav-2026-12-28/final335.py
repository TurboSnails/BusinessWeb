"""Final NAV with verified replacements and unresolved no-trade minutes omitted."""

import json

import numpy as np
import pandas as pd
from run335 import HERE, funding, paths, prices, scenario


def changes():
    return pd.read_csv(HERE / "reconciliation.csv.gz", parse_dates=["minute"])


def corrected(c, a):
    d = prices(c)
    for k in ("spot", "perp"):
        z = a[(a.coin == c) & (a.kind == k)].set_index("minute")
        bad = d[(d[k + "_zero"] == 1) | d[k + "_c"].isna()]
        assert bad.index.isin(z.index).all()
        live = z[z["diff"]]
        for suffix in "chl" if k == "spot" else "c":
            d.loc[live.index, k + "_" + suffix] = live[suffix]
            d.loc[
                d[k + "_zero"].eq(1) & ~d.index.isin(live.index), k + "_" + suffix
            ] = np.nan
        d.loc[live.index, k + "_zero"] = 0
    return d


def main():
    a = changes()
    modes = paths()
    pay = funding()
    result = {}
    extra = set()
    for c in ("BTC", "ETH"):
        d = corrected(c, a)
        result[c] = {}
        for k, group in modes.items():
            z = scenario(c, group[c], d, pay)
            result[c][k] = z
            for section in ("all", "late"):
                print(
                    c,
                    k,
                    section,
                    [
                        (mode, round(r["drawdown"] * 100, 4), r["missing"])
                        for mode, r in z[section]["draws"].items()
                    ],
                    flush=True,
                )
                for m in ("mark", "sale", "active"):
                    for leg in ("peak", "trough"):
                        q = z[section]["draws"][m][leg]
                        t = pd.Timestamp(q["time"])
                        for sym in ["spot", "perp"]:
                            if not (
                                (a.coin == c) & (a.minute == t) & (a.kind == sym)
                            ).any():
                                extra.add((c, sym[0], q["time"][:10]))
    if extra:
        p = HERE / "extra.json"
        prior = {tuple(x) for x in json.loads(p.read_text())} if p.exists() else set()
        p.write_text(json.dumps(sorted(prior | extra)) + "\n")
        raise ValueError(extra)
    (HERE / "final.json").write_text(
        json.dumps(result, indent=2, allow_nan=False, default=float) + "\n"
    )


if __name__ == "__main__":
    main()
