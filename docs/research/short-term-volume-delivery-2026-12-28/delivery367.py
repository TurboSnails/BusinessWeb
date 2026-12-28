"""Daily equal-weight comparisons. All reported performance numbers in percent."""

import json
from pathlib import Path

import numpy as np
import pandas as pd

HERE = Path(__file__).resolve().parent
RULES = ["P0", "P0+", "P2", "P2+"]


def net(r, live, bps=15):
    return ((1 + r) * (10000 - bps) / (10000 + bps) - 1).where(live, 0) * 100


def prepare(f):
    f = f.copy()
    for key, gross, live in [
        ("net", "gross", "live1"),
        ("late", "lateGross", "live2"),
        ("last", "lastGross", "lastLive"),
    ]:
        f[key] = net(f[gross], f[live])
    f["double"] = net(f.gross, f.live1, 30)
    f["edgeNet"] = f.net.where(~f.edge, 0.0)
    f["edgeGross"] = f.gross.where(~f.edge, 0.0)
    for k in ["gross", "lateGross", "lastGross", "edgeGross", "share"]:
        f[k] *= 100
    f["high"] = f.strong.astype(float) * 100
    return f


def compare(f, rule):
    n = rule[1]
    base = f["q" + n]
    if rule.endswith("+"):
        selected = base & f.strong
        control = base & ~f.strong
    else:
        selected = base
        control = f["p" + n] & ~base
    cols = ["gross", "net", "high", "share", "lateGross", "lastGross", "edgeGross"]
    groups = f.loc[control].groupby(["i", "third"])
    bench = groups[cols].mean().add_prefix("b_")
    bench["peers"] = groups.size()
    raw = f.loc[selected]
    match = raw.join(bench[bench.peers >= 3], on=["i", "third"], how="inner")
    assert not (selected & control).any()
    return raw, match


def infer(daily, n, seed):
    z = np.zeros(n)
    mu = daily.mean()
    z[daily.index.to_numpy()] = (daily.to_numpy() - mu) * n / len(daily)
    var = z @ z + 2 * sum((1 - i / 11) * (z[i:] @ z[:-i]) for i in range(1, 11))
    if var <= 0:
        return None, 1.0
    start = np.random.default_rng(seed).integers(n, size=(9999, (n + 10) // 11))
    length = np.minimum(11, n - 11 * np.arange(start.shape[1]))
    cs = np.r_[0, np.cumsum(np.r_[z, z[:10]])]
    null = (cs[start + length] - cs[start]).sum(axis=1) / n
    return float(n * mu / np.sqrt(var)), (1 + int((null >= mu).sum())) / 10000


def book(series):
    path = np.r_[1, np.cumprod(1 + series.to_numpy() / 100)]
    return {
        "return": float((path[-1] - 1) * 100),
        "dd": float(100 * (path / np.maximum.accumulate(path) - 1).min()),
    }


def group_stats(g):
    return {
        "days": len(g),
        "gross": float(g.gross.mean()),
        "net": float(g.net.mean()),
        "diff": float(g["diff"].mean()),
        "n": int(g.n.sum()),
    }


def evaluate(f, rule, days):
    raw, m = compare(f, rule)
    g = m.groupby("i")
    d = g.mean(numeric_only=True)
    d["n"] = g.size()
    for label, key, b in [
        ("diff", "net", "gross"),
        ("both", "net", "net"),
        ("free", "gross", "gross"),
        ("shareDiff", "share", "share"),
        ("highDiff", "high", "high"),
        ("twice", "double", "gross"),
        ("exitLast", "last", "lastGross"),
        ("delayed", "late", "lateGross"),
        ("noEdge", "edgeNet", "edgeGross"),
    ]:
        d[label] = d[key] - d["b_" + b]
    summary = group_stats(d)
    t, p = infer(d["diff"], len(days) - 2, 367 + RULES.index(rule))
    date = pd.Index([days[i] for i in d.index])
    raw_daily = raw.groupby("i").net.mean()
    summary.update(
        t=t,
        p=p,
        first=date[0],
        lastDay=date[-1],
        missed=int((~m.live1).sum()),
        unpricedLast=int((m.live1 & ~m.lastLive).sum()),
        rawN=len(raw),
        rawDays=len(raw_daily),
        rawNet=float(raw_daily.mean()),
        rawAccount=book(raw_daily),
        account=book(d.net),
        benchmark=book(d.b_net),
        trim=float(d["diff"].sort_values().iloc[:-10].mean()),
        before=group_stats(d[date < "2022"]),
        after=group_stats(d[date >= "2022"]),
        years={
            y: group_stats(d[date.str.startswith(y)])
            for y in sorted({x[:4] for x in date})
        },
    )
    fields = [
        "gross",
        "net",
        "b_gross",
        "b_net",
        "share",
        "b_share",
        "high",
        "b_high",
        "diff",
        "both",
        "free",
        "shareDiff",
        "highDiff",
        "twice",
        "exitLast",
        "delayed",
        "noEdge",
    ]
    summary.update({k: float(d[k].mean()) for k in fields})
    out = d[["n", *fields]].copy()
    out.insert(0, "signal", date)
    out.insert(1, "traded", [days[i + 1] for i in d.index])
    # Post-hoc descriptive intervals for the mechanism, never used in grading.
    summary["diagnosticCI"] = {}
    for key in ("both", "shareDiff", "highDiff"):
        z = np.zeros(len(days) - 2)
        center = float(d[key].mean())
        z[d.index.to_numpy()] = (d[key] - center) / len(d)
        se = np.sqrt(
            z @ z + 2 * sum((1 - i / 11) * (z[i:] @ z[:-i]) for i in range(1, 11))
        )
        summary["diagnosticCI"][key] = [
            center - 1.96 * float(se),
            center + 1.96 * float(se),
        ]
    return summary, out


def passed(r):
    return (
        r["n"] >= 300
        and r["days"] >= 100
        and (r["t"] or 0) >= 2.5
        and r["holm"] <= 0.05
        and min(min(s["net"], s["diff"]) for s in [r, r["before"], r["after"]]) > 0
        and min(
            r["trim"], r["twice"], r["exitLast"], r["delayed"], r["account"]["return"]
        )
        > 0
    )


def holm(s):
    floor = 0.0
    for i, x in enumerate(sorted(s.values(), key=lambda x: x["p"])):
        floor = max(floor, min(1.0, (len(s) - i) * x["p"]))
        x["holm"] = floor


def run():
    f = prepare(pd.read_parquet(HERE / "features.parquet"))
    meta = json.loads((HERE / "sources.json").read_text())
    results = {}
    daily = []
    for rule in RULES:
        s, d = evaluate(f, rule, meta["calendar"])
        results[rule] = s
        d.insert(0, "rule", rule)
        daily.append(d)
    holm(results)
    for rule, s in results.items():
        s["watch"] = passed(s)
        print(rule, s["n"], s["days"], s["net"], s["diff"], s["holm"], s["watch"])
    pd.concat(daily).to_csv(HERE / "daily.csv", index=False, float_format="%.10f")
    (HERE / "results.json").write_text(
        json.dumps(results, indent=2, allow_nan=False) + "\n"
    )


if __name__ == "__main__":
    run()
