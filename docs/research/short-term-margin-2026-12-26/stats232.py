"""Equal weight within month, then across months. Years are sign clusters."""

import gzip
import json

import numpy as np
import pandas as pd

from margin232 import HERE, RULES

# isort: split
from stats221 import holm, sign_test


def hac(z):
    cal = pd.period_range(z.index.min(), z.index.max(), freq="M").astype(str)
    x = (z - z.mean()).reindex(cal, fill_value=0.0).to_numpy()
    se = np.linalg.norm(np.convolve(x, np.ones(3))) / np.sqrt(3) / len(z)
    return float(z.mean() / se) if se else 0.0


def splits(y):
    return {
        "all": y,
        "early": y[y.month < "2019"],
        "recent": y[y.month >= "2019"],
        "sh": y[y.venue == "sh"],
        "sz": y[y.venue == "sz"],
    }


def summarize(y, book):
    a = y.groupby("month").mean(numeric_only=True)
    out = {
        "n": len(y),
        "dates": len(a),
        "gross": a.gross.mean(),
        "net": a.net.mean(),
        "positive": int((a.net > 0).sum()),
        "gap": a.gap.mean(),
        "gap_n": int(y.gap.count()),
        "stress": a.stress.mean(),
        "late": a.late.mean(),
        "account": book,
        "filled": (y.status != 1).mean(),
        "stuck": int((y.status == 2).sum()),
        "late_filled": (y.late_status != 1).mean(),
        "late_stuck": int((y.late_status == 2).sum()),
    }
    ok = (
        len(a) >= 100
        and out["filled"] >= 0.9
        and out["net"] > 0
        and book["nav"] > 1e6
        and book["open"] == 0
    )
    out["groups"] = {}
    for name, f in splits(y).items():
        z = f.groupby("month").mean(numeric_only=True)
        out["groups"][name] = {
            "months": len(z),
            "gross": z.gross.mean(),
            "net": z.net.mean(),
            "A": (z.net - z.A_gross).mean(),
            "B": (z.net - z.B_gross).mean(),
        }
    for c in "AB":
        d = a.net - a[c + "_gross"]
        r = {
            **sign_test(d),
            "diff": d.mean(),
            "t": hac(d),
            "paid": (a.net - a[c + "_net"]).mean(),
            "trim": d.nsmallest(len(d) - 5).mean(),
            "stress": (a.stress - a[c + "_gross"]).mean(),
            "late": (a.late - a[c + "_late"]).mean(),
            "annual": d.groupby(d.index.str[:4]).mean().to_dict(),
        }
        ok = (
            ok
            and r["diff"] >= 0.0025
            and r["t"] >= 3
            and min(r["trim"], r["stress"], r["late"]) > 0
            and all(z[c] > 0 for z in out["groups"].values())
        )
        out[c] = r
        paid = a.net - a[c + "_net"]
        r.update(
            paid_t=hac(paid),
            paid_p=sign_test(paid)["p"],
            paid_trim=paid.nsmallest(len(paid) - 5).mean(),
            paid_early=paid[paid.index < "2019"].mean(),
            paid_recent=paid[paid.index >= "2019"].mean(),
        )
    out["p"] = max(out["A"]["p"], out["B"]["p"])
    out["watch"] = bool(ok)
    return out


def patterns(frame, metrics):
    out = {}
    for k, f in frame.groupby("pattern"):
        out[k] = {}
        for name, z in splits(f).items():
            a = z.groupby("month").mean(numeric_only=True)
            groups = {}
            for key in metrics:
                y = a[[key + "_" + c for c in ["hit", "A", "B"]]].dropna()
                if y.empty:
                    continue
                hit, A, B = y.values.T
                groups[key] = {
                    "n": len(y),
                    "hit": hit.mean(),
                    "A": A.mean(),
                    "B": B.mean(),
                    "diffA": (hit - A).mean(),
                    "diffB": (hit - B).mean(),
                    "above": int((hit > A).sum()),
                }
            out[k][name] = dict(hits=int(z.hits.sum()), **groups)
    return out


def main():
    e = pd.read_csv(
        HERE / "events.csv.gz", dtype={"code": str}, float_precision="round_trip"
    )
    books = json.loads(gzip.decompress((HERE / "books.json.gz").read_bytes()))
    tests = {k: summarize(e[e.rule == k], books[k]["summary"]) for k in RULES}
    for k, p in holm(
        {k: max(t["A"]["paid_p"], t["B"]["paid_p"]) for k, t in tests.items()}
    ).items():
        tests[k]["paid_holm"] = p
    for k, p in holm({k: t["p"] for k, t in tests.items()}).items():
        r = tests[k]
        r.update(holm=p, watch=r["watch"] and p <= 0.05)
        print(
            k,
            *[
                round(r[h] * 100, 4)
                for h in ("gross", "net", "stress", "late", "gap", "filled")
            ],
            r["stuck"],
            round(p, 5),
        )
        for c in "AB":
            print(
                c,
                *[
                    round(r[c][h] * (100 if h not in ("p", "t") else 1), 4)
                    for h in ("diff", "t", "p", "paid", "trim", "stress", "late")
                ],
                *[round(z[c] * 100, 3) for z in list(r["groups"].values())[1:]],
            )
    p = patterns(pd.read_csv(HERE / "patterns.csv"), ["P", "growth", "positive"])
    for k, b in p.items():
        for g, t in b.items():
            print(
                k,
                g,
                t["hits"],
                [
                    (
                        r["n"],
                        round(100 * r["hit"], 3),
                        round(100 * r["diffA"], 3),
                        round(100 * r["diffB"], 3),
                        r["above"],
                    )
                    for h, r in t.items()
                    if h != "hits"
                ],
            )
    cols = [
        "gross",
        "net",
        "stress",
        "late",
        "A_gross",
        "B_gross",
        "A_net",
        "B_net",
        "A_late",
        "B_late",
        "gap",
    ]
    e.groupby(["rule", "month", "venue"])[cols].mean().to_csv(HERE / "monthly.csv")
    (HERE / "results.json").write_text(
        json.dumps(
            {"tests": tests, "patterns": p}, default=float, allow_nan=False, indent=2
        )
        + "\n"
    )


if __name__ == "__main__":
    main()
