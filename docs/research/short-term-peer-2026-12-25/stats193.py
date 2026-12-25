"""Descriptive timing split and test statistics for frozen peer cohorts."""

import gzip
import json

import pandas as pd

from peers193 import HERE, RULES, save

# isort: split
from scan import boot, holm


def load():
    params = {"float_precision": "round_trip", "dtype": {"code": str}}
    f = pd.read_csv(HERE / "events.csv.gz", parse_dates=["day"], **params).set_index("key")
    u = pd.read_csv(HERE / "pairs.csv.gz", **params)
    b = (
        u.groupby("key")[["gross", "net", "late_gross", "ret", "mom", "logcap", "future"]]
        .mean()
        .add_prefix("b_")
    )
    x = f.join(b)
    assert x.b_gross.isna().equals(x.n.eq(0))
    return x, u


def stratified(y):
    # Match weights before averaging across days. Each control seat has weight 1/n within its event.
    def aggregate(s):
        r = s.groupby("day")[["weight", "gross_w", "net_w", "future_w"]].sum()
        return {
            "days": len(r),
            "n": len(s),
            "gross": (r.gross_w / r.weight).mean(),
            "net": (r.net_w / r.weight).mean(),
            "filing_rate": (r.future_w / r.weight).mean(),
        }

    z = y.assign(gross_w=y.gross * y.weight, net_w=y.net * y.weight, future_w=y.future * y.weight)
    return {"full": aggregate(z), "no_filing": aggregate(z[~z.future]), "filing": aggregate(z[z.future])}


def summary(f, pairs, cal, acct):
    all_dates = f.groupby("day")[["net", "gross", "stress", "late"]].mean()
    g = f.dropna(subset=["a", "b_gross"]).copy()
    g["A"] = g.net - g.a
    g["B"] = g.net - g.b_gross
    g["both"] = g.net - g.b_net
    g["A_late"] = g.late - g.a_late
    g["B_late"] = g.late - g.b_late_gross
    g["A_stress"] = g.stress - g.a
    g["B_stress"] = g.stress - g.b_gross
    d = g.groupby("day")[
        [
            "net",
            "gross",
            "a",
            "b_gross",
            "b_net",
            "A",
            "B",
            "both",
            "A_late",
            "B_late",
            "A_stress",
            "B_stress",
            "ret",
            "b_ret",
            "logcap",
            "b_logcap",
            "mom",
            "b_mom",
        ]
    ].mean()
    tests = {}
    for name in ["A", "B", "both"]:
        diff = d[name]
        z = boot(diff, pd.Series(1.0, index=d.index), cal, 10)
        z.update(
            pre=diff[diff.index.year < 2019].mean(),
            post=diff[diff.index.year >= 2019].mean(),
            trim=diff.sort_values().iloc[:-10].mean(),
            annual=diff.groupby(diff.index.year).mean().to_dict(),
        )
        tests[name] = z
    p = max(tests[q]["p_boot"] if tests[q]["p_boot"] is not None else 1.0 for q in ["A", "B"])
    screen = (
        len(g) >= 0.7 * len(f)
        and len(d) >= 100
        and all(
            tests[q]["mean"] >= 0.0025
            and tests[q]["t_hac"] >= 3
            and min(
                tests[q]["pre"],
                tests[q]["post"],
                tests[q]["trim"],
                d[q + "_late"].mean(),
                d[q + "_stress"].mean(),
            )
            > 0
            for q in ["A", "B"]
        )
        and all_dates.net.mean() > 0
        and acct["end"] > 1e6
        and not acct["open"]
    )
    u = pairs[pairs.key.isin(g.index)].join(g[["day", "n"]], on="key")
    return {
        "n": len(f),
        "dates": len(all_dates),
        "unfilled": int((f.status == 1).sum()),
        "marked": int((f.status == 2).sum()),
        "avg": all_dates.mean().to_dict(),
        "matched": len(g),
        "comparable_dates": len(d),
        "coverage": len(g) / len(f),
        "slots": len(u),
        "unique": len(u.drop_duplicates(["t", "j"])),
        "paired": d.mean().to_dict(),
        "tests": tests,
        "p": p,
        "screen": bool(screen),
        "recipient": stratified(g.assign(weight=1.0)),
        "control": stratified(u.assign(weight=1.0 / u.n)),
    }


def main():
    f, u = load()
    cal = pd.DatetimeIndex(
        [r[0] for r in json.loads(gzip.decompress((HERE / "paths.json.gz").read_bytes()))["1L"]["path"]]
    )
    accts = json.loads((HERE / "accounts.json").read_text())
    r = {k: summary(f[f.rule == k], u, cal, accts[k]) for k in RULES}
    adjust = holm({k: z["p"] for k, z in r.items()})
    for k, z in r.items():
        z.update(holm=float(adjust[k]), watch=bool(z["screen"] and adjust[k] <= 0.05))
        print(k, z["matched"], z["comparable_dates"], z["avg"], z["holm"], z["watch"])
    save("results.json", r)


if __name__ == "__main__":
    main()
