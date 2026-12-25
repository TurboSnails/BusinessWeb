"""Paired differences by entry day. Intervals describe observed prices only."""

from collections import Counter

import numpy as np
import pandas as pd

from fetch214 import HERE, read, write
from match214 import D

DATES = [d for d in D if d >= "2013"]
N = len(DATES)
STARTS = np.random.default_rng(214).integers(N, size=(9999, (N + 20) // 21))


def blocks(v):
    a = np.r_[0, np.cumsum(np.r_[v, v[:21]])]
    j = STARTS[:, :-1]
    k = STARTS[:, -1]
    return (a[j + 21] - a[j]).sum(axis=1) + a[k + N - j.shape[1] * 21] - a[k]


def describe(d):
    assert d.index.is_unique and d.notna().all()
    s = d.reindex(DATES)
    assert len(d) == s.count()
    mu = d.mean()
    weights = blocks(s.notna().to_numpy(dtype=int))
    u = (s - mu).fillna(0).to_numpy()
    se = np.linalg.norm(np.convolve(u, np.ones(21))) / np.sqrt(21) / len(d)
    boot = mu + blocks(u)[weights > 0] / weights[weights > 0]
    return {
        "days": len(d),
        "mean": mu,
        "ci": np.quantile(boot, [0.025, 0.975]).tolist(),
        "draws": len(boot),
        "t": mu / se if se else None,
    }


def aggregate(z):
    return z.groupby("entry").mean(numeric_only=True)


def subgroups(z, fields):
    out = {}
    for label, s in [
        ("before", z[z.entry < "2025"]),
        ("after", z[z.entry >= "2025"]),
        ("sh", z[z.code.str.startswith("5")]),
        ("sz", z[z.code.str.startswith("1")]),
    ]:
        if not len(s):
            continue
        d = aggregate(s)
        out[label] = dict(n=len(s), days=len(d), **d[fields].mean().to_dict())
    out["fund"] = dict(
        count=z.code.nunique(), **z.groupby("code")[fields].mean().mean().to_dict()
    )
    return out


def slope(z):
    w = 1 / z.groupby("entry").code.transform("size")
    x = z.rate - np.average(z.rate, weights=w)
    return (x * z.sell * w).sum() / (x * x * w).sum()


def matched(rows, g):
    matched_rows = [r for r in rows if "diff" in r[g]]
    z = pd.DataFrame(
        [
            dict(entry=r["entry"], code=r["code"], rate=r["rate"], **r[g]["diff"])
            for r in matched_rows
        ]
    )
    d = aggregate(z)
    out = {
        "n": len(z),
        "count": z.code.nunique(),
        "ordinary": sum(len(r[g]["ordinary"]) for r in matched_rows),
        "days": len(d),
        "mean": d.mean().to_dict(),
        "segments": subgroups(z, ["net", "holding", "night", "sell", "closing"]),
        "intervals": {k: describe(d[k]) for k in ["net", "night", "sell", "closing"]},
    }
    for mode in ["current", "history"]:
        panel = pd.DataFrame(
            [dict(entry=r["entry"], **r[g][mode]) for r in matched_rows]
        )
        out[mode] = aggregate(panel).mean().to_dict()
    if g == "pair":
        narrow = z[z.rate <= z.rate.quantile(0.95)]
        out["slope"] = slope(z)
        out["trim_slope"] = slope(narrow)
        out["trim_n"] = len(narrow)
    return out


def execution(records, strict):
    def valid(row):
        return "later" in row and (not strict or not row["flags"])

    good = [r for r in records if valid(r["self"])]
    z = pd.DataFrame(
        [dict(entry=r["entry"], code=r["code"], **r["self"]) for r in good]
    )
    d = aggregate(z)
    out = {
        "n": len(z),
        "days": len(d),
        "count": z.code.nunique(),
        "small": int(z.limit.sum()),
        "mean": d[["opening", "later", "buy", "sell", "worst", "best"]]
        .mean()
        .to_dict(),
        "intervals": {k: describe(d[k]) for k in ["opening", "later", "sell"]},
        "segments": subgroups(z, ["opening", "later", "sell"]),
    }
    paired = [r for r in good if valid(r.get("other", {}))]
    pairs = pd.DataFrame(
        [
            {
                "entry": r["entry"],
                "before": r["self"]["opening"] - r["other"]["gross"],
                "after": r["self"]["later"] - r["other"]["later_gross"],
                "part": r["self"]["sell"] - (r["other"]["sell"]),
            }
            for r in paired
        ]
    )
    p = aggregate(pairs)
    out["pair"] = {
        "n": len(pairs),
        "days": len(p),
        "before": describe(p["before"]),
        "after": describe(p["after"]),
        "sell_net_difference": p.part.mean(),
    }
    minute = [r for r in good if "minute" in r]
    if minute:
        out["minute"] = {
            "n": len(minute),
            "ratio": float(np.median([r["minute"]["ratio"] for r in minute])),
            "small": sum(r["minute"]["limit"] for r in minute),
            "coarse": sum(r["self"]["limit"] for r in minute),
        }
    return out


def main():
    rows = read(HERE / "matched.json.gz")
    tape = read(HERE / "diagnostic.json.gz")
    out = {g: matched(rows, g) for g in ["single", "pair"]}
    for m, rr in tape["details"].items():
        checks = tape["checks"][m]
        out[m] = {
            "n": len(rr),
            "code_dates": len(checks),
            "issues": Counter(v for z in checks.values() for v in z["issues"]),
            "flags": Counter(",".join(e["self"]["flags"]) or "ok" for e in rr),
            "strict": execution(rr, True),
            "loose": execution(rr, False),
        }
    write(HERE / "results.json", out)


if __name__ == "__main__":
    main()
