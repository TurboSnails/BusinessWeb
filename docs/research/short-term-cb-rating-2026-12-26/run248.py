"""Long-only post-disclosure event tests. Use L-209 execution, never its selections."""

from collections import Counter, defaultdict

import numpy as np
import pandas as pd

from select248 import DS, HERE, RULES, load, market

# isort: split
from events209 import IX, write
from trade209 import FEE, book, trade

DATES = [d for d in DS if "2018" <= d <= "2026-11-02"]


def build():
    _, q, _, _ = market()
    records = []
    rows = []
    for r in load("selection.csv"):
        if r["status"] != "ok":
            continue
        k = r["code"]
        i = IX[r["entry"]]
        groups = {g: r[g].split() for g in "AB"}
        names = sorted({k, *groups["A"], *groups["B"]})
        prim, late = [{u: trade(q[u], i, 5, w) for u in names} for w in (0, 1)]
        a = prim[k]
        item = {
            s: r[s]
            for s in [
                "entry",
                "day",
                "id",
                "code",
                "kind",
                "timing",
                "old",
                "new",
                "price",
                "parity",
                "mom",
                "mid",
            ]
        }
        item.update(
            {
                s: a[s]
                for s in ["net", "gross", "gap", "status", "daytime", "double", "last"]
            }
        )
        item.update(
            late=late[k]["net"],
            marked=(1 + a["last"]) * (1 - FEE) / (1 + FEE) - 1
            if a["status"] == "unresolved"
            else a["net"],
        )
        for g, peers in groups.items():
            for key in ["net", "gross", "last"]:
                item[g + "_" + key] = sum(prim[u][key] for u in peers) / 5
            item[g + "_late"] = sum(late[u]["gross"] for u in peers) / 5
        for rule in r["rules"]:
            rows.append({**item, "rule": rule})
            records.append(
                {
                    "rule": rule,
                    "id": r["id"],
                    "code": k,
                    "size": float(r["size"]),
                    **groups,
                    "primary": prim,
                    "late": late,
                }
            )
    write(HERE / "orders.json.gz", records)
    z = pd.DataFrame(rows)
    z.to_csv(HERE / "events.csv", index=False)
    return records, z


def infer(d):
    n = len(DATES)
    assert d.index.is_unique and set(d.index) <= set(DATES)
    if len(d) < 20:
        return {"t": None, "p": 1.0, "ci": None}
    s = d.reindex(DATES)
    mu = d.mean()
    a = s.notna().to_numpy(dtype=float)
    v = (s - mu).fillna(0).to_numpy()
    se = np.linalg.norm(np.convolve(v, np.ones(21))) / (21**0.5 * len(d))

    def sums(x, k):
        cs = np.r_[0, np.cumsum(np.r_[x, x[:k]])]
        return cs[k : n + k] - cs[:n]

    rng = np.random.default_rng(248)

    def sample(x, j):
        return (
            sums(x, 21)[j[:, :-1]].sum(axis=1)
            + sums(x, n - (j.shape[1] - 1) * 21)[j[:, -1]]
        )

    boot = []
    while len(boot) < 9999:
        idx = rng.integers(n, size=(9999 - len(boot), (n + 20) // 21))
        den = sample(a, idx)
        good = den > 0
        boot.extend((sample(v, idx)[good] / den[good]).tolist())
    boot = np.asarray(boot)
    return {
        "t": float(mu / se) if se > 0 else None,
        "p": float((1 + np.sum(boot >= mu)) / 10000),
        "ci": np.quantile(boot + mu, [0.025, 0.975]).tolist(),
    }


def avg(series):
    return float(series.mean()) if len(series) else None


def compare(x, g):
    a = x.groupby("entry").mean(numeric_only=True)
    d = a.net - a[g + "_gross"]

    def sub(mask):
        z = x[mask]
        return avg((z.net - z[g + "_gross"]).groupby(z.entry).mean())

    return {
        **infer(d),
        "diff": avg(d),
        "ctrl": avg(a[g + "_gross"]),
        "same": avg(a.net - a[g + "_net"]),
        "marked": avg(a.marked - a[g + "_last"]),
        "early": sub(x.timing == "early"),
        "sh": sub(x.code.str.startswith("11")),
        "sz": sub(x.code.str.startswith("12")),
        "before": avg(d[d.index < "2024"]),
        "after": avg(d[d.index >= "2024"]),
        "trim": avg(d.sort_values().iloc[:-10]),
        "double": avg(a.double - a[g + "_gross"]),
        "late": avg(a.late - a[g + "_late"]),
    }


def reduce_book(b):
    pnl = defaultdict(float)
    for o in b["orders"]:
        pnl[o["entry"]] += o["pnl"]
    return {
        **b["summary"],
        "trim5": sum(sorted(pnl.values())[:-5]),
        "missed": dict(Counter(v[1] for v in b["missed"])),
    }


def failures(r):
    flags = []
    if r["n"] < 100 or r["days"] < 80:
        flags.append("sample")
    if r["fill"] < 0.85 or r["unresolved"]:
        flags.append("fill")
    if r["net"] <= 0:
        flags.append("net")
    if r["holm"] > 0.05:
        flags.append("Holm")
    if min(r["accounts"]["primary"][k] for k in ["after", "trim5"]) <= 0:
        flags.append("profit")
    for g in "AB":
        if r[g]["diff"] < 0.0025 or (r[g]["t"] or 0) < 3:
            flags.append(g)
        for fld in ["sh", "sz", "before", "after", "trim", "double", "late", "early"]:
            if (r[g][fld] or 0) <= 0:
                flags.append(g + "_" + fld)
    return flags


def adjust(results):
    last = 0
    for i, r in enumerate(sorted(results.values(), key=lambda r: r["p"])):
        last = min(1.0, max(last, (len(results) - i) * r["p"]))
        r["holm"] = last


def main():
    records, z = build()
    results = {}
    accounts = {}
    for k in RULES:
        x = z[z.rule == k].copy()
        assert len(x)
        a = x.groupby("entry").mean(numeric_only=True)
        early = set(x.loc[x.timing == "early", "id"])
        sub = [r for r in records if r["rule"] == k]
        accounts[k] = {
            "primary": book(sub),
            "late": book(sub, "late"),
            "double": book(sub, fee=2 * FEE),
            "early": book([r for r in sub if r["id"] in early]),
        }
        unavailable = sum(
            t["status"] == "unresolved"
            for r in sub
            for mode in ("primary", "late")
            for t in r[mode].values()
        )
        years = {}
        for y, v in a.groupby(a.index.str[:4]):
            years[y] = {
                "days": len(v),
                "net": avg(v.net),
                "A": avg(v.net - v.A_gross),
                "B": avg(v.net - v.B_gross),
            }
        r = {
            "n": len(x),
            "days": len(a),
            "bonds": x.code.nunique(),
            "early": len(early),
            "years": years,
            "gross": avg(a.gross),
            "net": avg(a.net),
            "median": a.net.median(),
            "gap": avg(a.gap.dropna()),
            "win": avg(a.net > 0),
            "fill": avg(x.status.isin(["exit", "unresolved"])),
            "statuses": dict(Counter(x.status)),
            "double": avg(a.double),
            "late": avg(a.late),
            "marked": avg(a.marked),
            "unresolved": unavailable,
            "accounts": {label: reduce_book(b) for label, b in accounts[k].items()},
            "A": compare(x, "A"),
            "B": compare(x, "B"),
        }
        r["p"] = max(r["A"]["p"], r["B"]["p"])
        results[k] = r
    adjust(results)
    for k, r in results.items():
        r["failures"] = failures(r)
        r["watch"] = not r["failures"]
        print(
            k,
            r["n"],
            r["days"],
            r["net"],
            r["A"]["diff"],
            r["B"]["diff"],
            r["holm"],
            r["watch"],
        )
    write(HERE / "accounts.json.gz", accounts)
    write(HERE / "results.json", results)


if __name__ == "__main__":
    main()
