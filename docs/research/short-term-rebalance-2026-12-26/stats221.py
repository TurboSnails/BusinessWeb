"""Treat a rebalance as one observation and an announcement year as one sign cluster."""

import gzip
import json

import numpy as np
import pandas as pd

from rebalance221 import HERE, RULES, save


def table(name):
    return pd.read_csv(
        HERE / (name + ".csv.gz"),
        dtype={"code": str, "A": str, "B": str},
        float_precision="round_trip",
    )


def sign_test(z):
    years = z.groupby(z.index.str[:4]).sum().to_numpy()
    possible = np.zeros(1)
    for v in years:
        possible = np.r_[possible + v, possible - v]
    return {
        "p": float(np.mean(possible >= years.sum() - 1e-12)),
        "years": len(years),
        "patterns": len(possible),
    }


def holm(p):
    order = sorted(p, key=p.get)
    v = 0.0
    out = {}
    for i, k in enumerate(order):
        v = max(v, min(1.0, p[k] * (len(p) - i)))
        out[k] = v
    return out


def means(f):
    if not len(f):
        return {"n": 0, "dates": 0}
    a = f.groupby("announced").mean(numeric_only=True)
    return {
        "n": len(f),
        "dates": len(a),
        "net": a.net.mean(),
        "A": (a.net - a.A_gross).mean(),
        "B": (a.net - a.B_gross).mean(),
    }


def analyze(f, book):
    a = f.groupby("announced").mean(numeric_only=True)
    out = {
        **means(f),
        "gross": a.gross.mean(),
        "stress": a.stress.mean(),
        "late": a.late.mean(),
        "gap": a.gap.mean(),
        "gap_n": int(f.gap.count()),
        "ratio": f.groupby("announced").ratio.median().median(),
        "ratio_n": int(f.ratio.count()),
        "status": {str(k): int(v) for k, v in f.status.value_counts().items()},
        "account": book,
        "positive": int((a.net > 0).sum()),
        "net_trim": a.net.sort_values().iloc[:-2].mean(),
    }
    out["groups"] = {
        k: means(s)
        for k, s in {
            "early": f[f.announced < "2019"],
            "recent": f[f.announced >= "2019"],
            "dated": f[~f.uncertain],
            "switch": f[f.cross == "switch"],
            "other": f[f.cross == "other"],
        }.items()
    }
    p = 0.0
    ok = len(a) >= 15 and book["nav"] > 1e6 and not book["open"]
    for ref in "AB":
        d = a.net - a[ref + "_gross"]
        measures = {
            **sign_test(d),
            "same": (a.net - a[ref + "_net"]).mean(),
            "wins": int((d > 0).sum()),
            "trim": d.sort_values().iloc[:-2].mean(),
            "stress": (a.stress - a[ref + "_gross"]).mean(),
            "late": (a.late - a[ref + "_late"]).mean(),
            "median": d.median(),
        }
        p = max(p, measures["p"])
        ok = (
            ok
            and d.mean() >= 0.005
            and measures["wins"] * 3 >= len(a) * 2
            and min(
                measures["trim"],
                measures["late"],
                measures["stress"],
                out["groups"]["early"][ref],
                out["groups"]["recent"][ref],
            )
            > 0
        )
        out["vs" + ref] = measures
    out.update(p=p, screen=bool(ok))
    return out


def main():
    f = table("events")
    book = json.loads(gzip.decompress((HERE / "books.json.gz").read_bytes()))
    results = {k: analyze(f[f.rule == k], book[k]["summary"]) for k in RULES}
    for k, p in holm({k: x["p"] for k, x in results.items()}).items():
        v = results[k]
        v.update(holm=p, watch=bool(v["screen"] and p <= 0.05))
        print(
            k,
            [
                (s, round(v[s] * 100, 4))
                for s in ["gross", "net", "A", "B", "gap", "net_trim", "late", "stress"]
            ],
            v["positive"],
            v["ratio"],
            p,
        )
        for ref in "AB":
            print(ref, {n: round(x, 5) for n, x in v["vs" + ref].items()})
    save("results.json", {"tests": results})
    rows = []
    for (k, d), y in f.groupby(["rule", "announced"]):
        rows.append(
            {
                "rule": k,
                "announced": d,
                "entry": y.entry.iloc[0],
                "exit": y.exit.iloc[0],
                "effective": y.effective.iloc[0],
                "uncertain": bool(y.uncertain.iloc[0]),
                **means(y),
                "gross": y.gross.mean(),
                "gap": y.gap.mean(),
                "ratio": y.ratio.median(),
                "late": y.late.mean(),
                "stress": y.stress.mean(),
            }
        )
    pd.DataFrame(rows).to_csv(HERE / "batches.csv", index=False)


if __name__ == "__main__":
    main()
