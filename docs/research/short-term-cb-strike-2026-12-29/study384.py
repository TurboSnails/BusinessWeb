"""L-384. Rank with only pre-subscription information, then attach cash flows."""

import json
from fractions import Fraction
from hashlib import sha256

import numpy as np
import pandas as pd
from terms384 import HERE, PREV

MONTHS = pd.period_range("2017-09", "2023-07", freq="M").astype(str)
TESTS = ["A", "B"]


def digest():
    paths = [
        HERE / f
        for f in [
            "PLAN.md",
            "terms384.py",
            "terms.csv",
            "prices384.py",
            "prices.csv",
            "study384.py",
        ]
    ] + [PREV / "issues.csv"]
    return sha256(b"".join(p.read_bytes() for p in paths)).hexdigest()


def choose(z):
    z = z.copy()
    scores = [
        Fraction(str(r.close)) / Fraction(str(r.strike)) if r.live else Fraction(-1)
        for r in z.itertuples()
    ]
    z["A"] = [x >= 1 for x in scores]
    z["parity"] = [float(100 * x) if x > 0 else None for x in scores]
    z["count"] = z.groupby("sub").code.transform("size")
    z["B"] = False
    z["tie"] = False
    for ix in z.groupby("sub").indices.values():
        if len(ix) < 2:
            continue
        top = max(scores[i] for i in ix)
        if top < 0:
            continue
        ties = [i for i in ix if scores[i] == top]
        winner = min(ties, key=lambda i: z.code.iloc[i])
        z.iloc[winner, z.columns.get_loc("B")] = True
        if len(ties) > 1:
            z.iloc[ties, z.columns.get_loc("tie")] = True
    return z


def data():
    terms = pd.read_csv(HERE / "terms.csv", dtype=str)
    quotes = pd.read_csv(
        HERE / "prices.csv", dtype={"code": str, "stock": str, "close": str}
    )
    z = terms.merge(quotes, on=["code", "stock"], validate="one_to_one")
    assert (z.disclosed <= z.prev).all() and (z.prev < z["sub"]).all() and len(z) == 765
    z = choose(z)
    cash = pd.read_csv(
        PREV / "issues.csv", dtype={"code": str}, float_precision="round_trip"
    )
    cash = cash.loc[
        cash["sub"] < "2023-08",
        [
            "code",
            "sub",
            "market",
            "name",
            "pay",
            "listing",
            "opening",
            "hands",
            "gain",
            "expected",
            "stress",
            "time",
            "notice",
        ],
    ]
    assert set(z.code) == set(cash.code)
    z = (
        z.merge(cash, on=["code", "sub"], validate="one_to_one")
        .sort_values(["sub", "code"])
        .reset_index(drop=True)
    )
    assert (
        len(z) == 765
        and z["sub"].nunique() == 534
        and z[z["count"] > 1]["sub"].nunique() == 178
    )
    z["below"] = z.opening < 100
    return z


def date_totals(z, k, ref, field):
    weight = z[k].astype(float)
    if ref == "base":
        weight -= 1 if k == "A" else 1 / z["count"]
    return (weight * z[field]).groupby(z["sub"]).sum()


def inference(z, k, ref, ix):
    d = date_totals(z, k, ref, "expected")
    counts = z.groupby("sub").size() if k == "A" else pd.Series(1, index=d.index)

    def month(a):
        return a.groupby(a.index.str[:7]).sum().reindex(MONTHS, fill_value=0).to_numpy()

    x, n = month(d), month(counts)
    mu = x.sum() / n.sum()
    s = x - mu * n
    var = s @ s + 2 * sum((1 - i / 3) * (s[i:] @ s[:-i]) for i in (1, 2))
    den = n[ix].sum(axis=1)
    assert den.min() > 0 and var > 0
    centered = s[ix].sum(axis=1) / den
    p = (1 + int((centered >= mu).sum())) / 50000
    t = x.sum() / np.sqrt(var)
    stress = {
        "since19": d[d.index >= "2019"].sum(),
        "pre": d[d.index < "2021"].sum(),
        "post": d[d.index >= "2021"].sum(),
        "drop5": d.sum() - d.nlargest(5).sum(),
        **{f: date_totals(z, k, ref, f).sum() for f in ["time", "stress"]},
    }
    if k == "A":
        stress.update(
            {
                m: date_totals(g, k, ref, "expected").sum()
                for m, g in z.groupby("market")
            }
        )
    return {
        "total": x.sum(),
        "mean": mu,
        "t": t,
        "p": p,
        "ci": (mu - np.quantile(centered, [0.975, 0.025])).tolist(),
        "checks": stress,
        "screen": bool(mu >= 1 and t >= 3 and min(stress.values()) > 0),
    }


def describe(z, k):
    x = z if k == "A" else z[z["count"] > 1]
    g = x[x[k]]
    baseline = x.expected.sum() if k == "A" else x.groupby("sub").expected.mean().sum()
    return {
        "days": x["sub"].nunique(),
        "n": len(x) if k == "A" else x["sub"].nunique(),
        "issues": len(x),
        "sent": len(g),
        "all": x.expected.sum(),
        "base": baseline,
        "net": g.expected.sum(),
        "delta": g.expected.sum() - baseline,
        "lots": g.hands.sum(),
        "allLots": x.hands.sum(),
        "below": g.below.sum(),
        "loss": g.loc[g.expected < 0, "expected"].sum(),
    }


def group(g):
    return {
        "n": len(g),
        "below": g.below.sum(),
        "belowNet": g.loc[g.below, "expected"].sum(),
        "expected": g.expected.sum(),
        "hands": g.hands.sum(),
        "gain": g.gain.mean(),
        "weighted": g.expected.sum() / g.hands.sum(),
        "lots": g.hands.mean(),
        "mean": g.expected.mean(),
    }


def stats(z):
    rng = np.random.default_rng(384)
    n = len(MONTHS)
    start = rng.integers(n, size=(49999, (n + 2) // 3))
    ix = (start[:, :, None] + np.arange(3)).reshape(len(start), -1)[:, :n] % n
    out = {}
    for k in TESTS:
        x = z if k == "A" else z[z["count"] > 1]
        r = describe(z, k)
        r["annual"] = {year: describe(g, k) for year, g in z.groupby(z["sub"].str[:4])}
        r["cash"] = inference(x, k, "zero", ix)
        r["benchmark"] = inference(x, k, "base", ix)
        r["p"] = max(r["cash"]["p"], r["benchmark"]["p"])
        out[k] = r
    prev = 0
    for i, k in enumerate(sorted(TESTS, key=lambda k: out[k]["p"])):
        r = out[k]
        prev = r["holm"] = max(prev, min(1, (2 - i) * r["p"]))
        r["watch"] = bool(
            r["days"] >= 100
            and z.live.all()
            and prev <= 0.05
            and r["cash"]["screen"]
            and r["benchmark"]["screen"]
        )
    return out


def main():
    z = data()
    z.to_csv(HERE / "issues.csv", index=False)
    m = z[z["count"] > 1]
    picked = m[m.B].set_index("sub")
    other = m[~m.B].groupby("sub")[["gain", "hands", "expected", "below"]].mean()
    same = {
        v: {
            "top": picked[v].mean(),
            "rest": other[v].mean(),
            "higher": (picked[v] > other[v]).sum(),
        }
        for v in other
    }
    out = {
        "hash": digest(),
        "tests": stats(z),
        "tie": z.loc[z.tie, "sub"].nunique(),
        "equal": (z.parity == 100).sum(),
        "buckets": {
            k: group(g) for k, g in [("all", z), ("A", z[z.A]), ("skip", z[~z.A])]
        },
        "same": same,
    }
    (HERE / "results.json").write_text(
        json.dumps(out, allow_nan=False, default=lambda x: x.item(), indent=2) + "\n"
    )
    for k, r in out["tests"].items():
        print(k, r["net"], r["delta"], r["holm"], r["watch"])


if __name__ == "__main__":
    main()
