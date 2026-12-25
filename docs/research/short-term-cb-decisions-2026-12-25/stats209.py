"""Calendar-based event inference. Empty dates remain in the block draws."""

from collections import Counter

import numpy as np
import pandas as pd

from events209 import DS, HERE, RULES, read, write
from trade209 import FEE

DATES = [d for d in DS if "2018" <= d <= "2026-11-02"]


def infer(x):
    s = x.reindex(DATES)
    assert s.count() == len(x) > 10
    mu = x.mean()
    a = s.notna().to_numpy().astype(float)
    v = (s - mu).fillna(0.0).to_numpy()
    n = len(v)
    se = np.linalg.norm(np.convolve(v, np.ones(21))) / np.sqrt(21) / len(x)

    def sums(w, k):
        cs = np.r_[0.0, np.cumsum(np.r_[w, w[:k]])]
        return cs[k : k + n] - cs[:n]

    start = np.random.default_rng(209).integers(n, size=(9999, (n + 20) // 21))

    def total(w):
        end = n - (start.shape[1] - 1) * 21
        return sums(w, 21)[start[:, :-1]].sum(axis=1) + sums(w, end)[start[:, -1]]

    count = total(a)
    assert min(count) > 0
    boot = total(v) / count
    return {
        "t": mu / se,
        "p": (1 + int((boot >= mu).sum())) / 10000,
        "ci": np.quantile(boot + mu, [0.025, 0.975]).tolist(),
    }


def compare(z, key):
    a = z.groupby("entry").mean(numeric_only=True)
    d = a.net - a[key + "_gross"]
    last = z.net.copy()
    failed = z.status.eq("unresolved")
    last.loc[failed] = (1 + z.loc[failed, "last"]) * (1 - FEE) / (1 + FEE) - 1
    marked = last.groupby(z.entry).mean()

    def venue(code):
        v = z[z.code.str.startswith(code)]
        return (v.net - v[key + "_gross"]).groupby(v.entry).mean().mean()

    return dict(
        **infer(d),
        diff=d.mean(),
        same=(a.net - a[key + "_net"]).mean(),
        last=(marked - a[key + "_last"]).mean(),
        last_net=marked.mean(),
        gap=a[key + "_gap"].mean(),
        ctrl=a[key + "_gross"].mean(),
        before=d[d.index < "2024"].mean(),
        after=d[d.index >= "2024"].mean(),
        sh=venue("11"),
        sz=venue("12"),
        trim=d.nsmallest(len(d) - 10).mean(),
        double=(a.double - a[key + "_gross"]).mean(),
        late=(a.late - a[key + "_late"]).mean(),
        strict=(a.strict - a[key + "_strict"]).mean(),
    )


def watch(r):
    return bool(
        r["n"] >= 100
        and r["days"] >= 80
        and r["fill"] >= 0.85
        and r["net"] > 0
        and r["unresolved"] == 0
        and r["account"]["after"] > 0
        and r["holm"] <= 0.05
        and all(
            r[g]["diff"] >= 0.0025
            and r[g]["t"] >= 3
            and all(
                r[g][key] > 0
                for key in [
                    "before",
                    "after",
                    "sh",
                    "sz",
                    "trim",
                    "late",
                    "strict",
                    "double",
                ]
            )
            for g in ["A", "B"]
        )
    )


def events():
    return pd.read_csv(
        HERE / "events.csv",
        dtype={"code": str, "id": str},
        float_precision="round_trip",
    )


def main():
    z = events()
    accounts = read(HERE / "accounts.json.gz")
    orders = read(HERE / "orders.json.gz")
    results = {}
    for k in RULES:
        x = z[z.rule.eq(k)]
        a = x.groupby("entry").mean(numeric_only=True)
        status = Counter(
            t["status"]
            for r in orders
            if r["rule"] == k
            for f in ["primary", "late"]
            for t in r[f].values()
        )
        r = {
            "n": len(x),
            "days": len(a),
            "bonds": x.code.nunique(),
            "wins": int(a.net.gt(0).sum()),
            "fill": x.status.isin(["exit", "unresolved"]).mean(),
            "gross": a.gross.mean(),
            "net": a.net.mean(),
            "double": a.double.mean(),
            "late": a.late.mean(),
            "strict": a.strict.mean(),
            "median": a.net.median(),
            "gap": a.gap.mean(),
            "daytime": a.daytime.mean(),
            "gaps": int(x.gap.notna().sum()),
            "status": x.status.value_counts().to_dict(),
            "unresolved": status["unresolved"],
            "account": accounts[k]["primary"]["summary"],
            "accounts": {f: t["summary"] for f, t in accounts[k].items()},
            "A": compare(x, "A"),
            "B": compare(x, "B"),
        }
        r["p"] = max(r["A"]["p"], r["B"]["p"])
        results[k] = r
    last = 0.0
    for j, r in enumerate(sorted(results.values(), key=lambda r: r["p"])):
        last = min(1, max(last, (6 - j) * r["p"]))
        r["holm"] = last
        r["watch"] = watch(r)
    write(HERE / "results.json", results)
    for k, r in results.items():
        print(
            k,
            r["days"],
            r["n"],
            r["status"],
            r["unresolved"],
            *[
                round(r[f] * 100, 3)
                for f in ["gap", "daytime", "gross", "net", "strict", "double", "late"]
            ],
            *[round(r[f]["diff"] * 100, 3) for f in "AB"],
            r["holm"],
            r["watch"],
            r["account"],
        )


if __name__ == "__main__":
    main()
