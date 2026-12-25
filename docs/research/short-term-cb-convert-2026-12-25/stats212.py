"""Equal entry dates, calendar HAC, centered circular blocks, and Holm."""

import numpy as np
import pandas as pd

from events212 import HERE, MODES, RULES, read, write

# isort: split
from stats209 import DATES


def infer(d):
    if len(d) < 11:
        return {"t": None, "p": 1.0, "ci": None, "draws": 0}
    s = d.reindex(DATES)
    assert s.count() == len(d)
    n = len(s)
    mu = d.mean()
    valid = s.notna().to_numpy().astype(int)
    x = (s - mu).fillna(0.0).to_numpy()
    se = np.linalg.norm(np.convolve(x, np.ones(21))) / np.sqrt(21) / len(d)
    starts = np.random.default_rng(209).integers(n, size=(9999, (n + 20) // 21))

    def blocks(v):
        a = np.r_[0, np.cumsum(np.r_[v, v[:21]])]
        j = starts[:, :-1]
        k = starts[:, -1]
        return (a[j + 21] - a[j]).sum(axis=1) + a[k + n - j.shape[1] * 21] - a[k]

    weights = blocks(valid)
    vals = blocks(x)[weights > 0] / weights[weights > 0]
    return {
        "t": mu / se if se else None,
        "draws": len(vals),
        "ci": np.quantile(vals + mu, [0.025, 0.975]).tolist(),
        "p": (1 + int((vals >= mu).sum())) / (len(vals) + 1),
    }


def compare(z, g):
    d = z.groupby("entry").mean(numeric_only=True)
    dif = d.net - d[g + "_gross"]

    def venue(s):
        v = z[z.code.str.startswith(s)]
        if v.empty:
            return None
        return (v.net - v[g + "_gross"]).groupby(v.entry).mean().mean()

    return dict(
        **infer(dif),
        diff=dif.mean(),
        ctrl=d[g + "_gross"].mean(),
        same=(d.net - d[g + "_net"]).mean(),
        sh=venue("11"),
        sz=venue("12"),
        before=dif[dif.index < "2024"].mean(),
        after=dif[dif.index >= "2024"].mean(),
        trim=dif.sort_values().iloc[:-10].mean(),
        double=(d.double - d[g + "_gross"]).mean(),
        late=(d.late - d[g + "_late"]).mean(),
        opening=(d.opening - d[g + "_opening"]).mean(),
    )


def failures(r):
    criteria = {
        "bonds": r["n"] >= 100,
        "dates": r["days"] >= 80,
        "fill": r["fill"] >= 0.85,
        "profit": r["net"] > 0,
        "account": r["accounts"]["primary"]["after"] > 0,
        "exit": r["unresolved"] == 0,
        "holm": r["holm"] <= 0.05,
    }
    for g in "AB":
        x = r[g]
        criteria[g + "_diff"] = x["diff"] >= 0.0025
        criteria[g + "_t"] = x["t"] is not None and x["t"] >= 3
        for col in ["sh", "sz", "before", "after", "trim", "double", "late", "opening"]:
            criteria[g + "_" + col] = x[col] is not None and x[col] > 0
    return [k for k, v in criteria.items() if not v]


def mechanism(z):
    y = z.dropna(subset=["conversion"]).copy()
    means = (
        y.groupby("entry")[
            ["gross", "conversion", "residual", "premium", "prem_buy", "prem_exit"]
        ]
        .mean()
        .mean()
    )
    return dict(
        n=len(y),
        dates=int(y.entry.nunique()),
        **means.to_dict(),
        gone=int((y.prem_buy >= -1e-9).sum()),
        still=int((y.prem_exit < -1e-9).sum()),
        parity_down=int((y.conversion < 0).sum()),
        dearer=int((y.gross > 0).sum()),
    )


def holm(out):
    last = 0.0
    for i, row in enumerate(sorted(out.values(), key=lambda v: v["p"])):
        last = min(1.0, max(last, (len(out) - i) * row["p"]))
        row["holm"] = last


def main():
    orders = {r["id"]: r for r in read(HERE / "orders.json.gz")}
    acct = read(HERE / "accounts.json.gz")
    x = pd.read_csv(
        HERE / "events.csv", dtype={"code": str}, float_precision="round_trip"
    )
    out = {}
    for rule in RULES:
        z = x[x.rule == rule]
        assert z.code.nunique() == len(z)
        d = z.groupby("entry").mean(numeric_only=True)
        failed = sum(
            t["status"] == "unresolved"
            for uid in z.id
            for mode in MODES
            for t in orders[uid][mode].values()
        )
        r = {
            "n": len(z),
            "days": len(d),
            "wins": int((d.net > 0).sum()),
            "fill": z.status.isin(["exit", "unresolved"]).mean(),
            "net": d.net.mean(),
            "gross": d.gross.mean(),
            "median": d.net.median(),
            "double": d.double.mean(),
            "late": d.late.mean(),
            "opening": d.opening.mean(),
            "status": z.status.value_counts().to_dict(),
            "unresolved": failed,
            "accounts": {k: v["summary"] for k, v in acct[rule].items()},
            "mechanism": mechanism(z),
            "annual": {
                k: {
                    "days": len(t),
                    "net": t.net.mean(),
                    "diff": (t.net - t.B_gross).mean(),
                }
                for k, t in d.groupby(d.index.str[:4])
            },
            "A": compare(z, "A"),
            "B": compare(z, "B"),
        }
        r["p"] = max(r["A"]["p"], r["B"]["p"])
        out[rule] = r
    holm(out)
    for k, r in out.items():
        r["fail"] = failures(r)
        r["watch"] = not r["fail"]
        print(k, r["n"], r["days"], r["net"], r["B"]["diff"], r["holm"], r["watch"])
    write(HERE / "results.json", out)


if __name__ == "__main__":
    main()
