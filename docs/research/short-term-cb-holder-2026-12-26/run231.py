"""Backtest holder-sale disclosures under both original and reviewed classifications."""

from statistics import mean

import numpy as np
import pandas as pd

from select231 import DS, HERE, IX, RULES, m, market, sample

# isort: split
from trade209 import FEE, book, trade

DAYS = [d for d in DS if "2018" <= d <= "2026-11-02"]
STARTS = np.random.default_rng(231).integers(
    len(DAYS), size=(9999, (len(DAYS) + 20) // 21)
)


def infer(delta):
    series = delta.reindex(DAYS)
    assert len(delta) == series.count() and len(delta) > 10
    mu = delta.mean()
    v = (series - mu).fillna(0.0).to_numpy()
    se = np.linalg.norm(np.convolve(v, np.ones(21))) / np.sqrt(21) / len(delta)

    def sums(values):
        cs = np.r_[0.0, np.cumsum(np.r_[values, values[:20]])]
        lengths = np.full(STARTS.shape[1], 21)
        lengths[-1] = len(values) - 21 * (len(lengths) - 1)
        return (cs[STARTS + lengths] - cs[STARTS]).sum(axis=1)

    n = sums(series.notna().to_numpy(float))
    assert min(n) > 0
    boot = sums(v) / n
    return {
        "t": mu / se,
        "p": (1 + int((boot >= mu).sum())) / 10000,
        "ci": np.quantile(mu + boot, [0.025, 0.975]).tolist(),
    }


def build(z, q):
    new = m.read(m.HERE / "book.json.gz")["all"]["15"]["orders"]
    active = {(v["code"], d) for v in new for d in DS[IX[v["entry"]] : IX[v["end"]]]}
    orders = []
    rows = []
    for r in z.itertuples():
        i = IX[r.entry]
        a, b = r.A.split(), r.B.split()
        for h in (1, 5):
            names = sorted({r.code, *a, *b})
            primary, late = [{c: trade(q[c], i, h, w) for c in names} for w in (0, 1)]
            t = primary[r.code]
            control = {"A": a, "B": b}
            overlap = any(
                (r.code, d) in active for d in DS[i : IX[t.get("end", DS[i + h])]]
            )
            row = {
                "id": r.id,
                "code": r.code,
                "entry": r.entry,
                "size": r.size,
                "status": t["status"],
                "late": late[r.code]["net"],
                "prior": r.prior,
                "B_prior": r.B_prior,
                "overlap": overlap,
                "bucket": r.bucket,
                "weak": r.weak,
                "name": r.name,
                "path": r.path,
                **{
                    k: t[k]
                    for k in ["net", "gross", "double", "gap", "daytime", "last"]
                },
            }
            for key, cs in control.items():
                for field in ("gross", "net", "last"):
                    row[key + "_" + field] = mean(primary[c][field] for c in cs)
                row[key + "_late"] = mean(late[c]["gross"] for c in cs)
            for prefix in ["S", "W"] if r.weak else ["S"]:
                rule = prefix + str(h)
                orders.append(
                    {
                        "rule": rule,
                        "id": r.id,
                        "code": r.code,
                        "size": r.size,
                        **control,
                        "primary": primary,
                        "late": late,
                    }
                )
                rows.append(dict(row, rule=rule))
    return orders, pd.DataFrame(rows)


def group(z):
    if z.empty:
        return None
    g = z.groupby("entry").mean(numeric_only=True)
    return {
        "n": len(z),
        "days": len(g),
        "net": g.net.mean(),
        **{j: (g.net - g[j + "_gross"]).mean() for j in "AB"},
    }


def compare(x, d, k):
    s = d.net - d[k + "_gross"]
    mark = x.net.copy()
    bad = x.status == "unresolved"
    mark.loc[bad] = (1 + x.loc[bad, "last"]) * (1 - FEE) / (1 + FEE) - 1
    return {
        **infer(s),
        "diff": s.mean(),
        "same": (d.net - d[k + "_net"]).mean(),
        "marked": (mark.groupby(x.entry).mean() - d[k + "_last"]).mean(),
        "trim": s.nsmallest(len(s) - 10).mean(),
        "late": (d.late - d[k + "_late"]).mean(),
        "double": (d.double - d[k + "_gross"]).mean(),
    }


def summary(x, records, accounts):
    d = x.groupby("entry").mean(numeric_only=True)
    r = {
        "n": len(x),
        "days": len(d),
        "bonds": x.code.nunique(),
        "filled": int(x.status.isin(["exit", "unresolved"]).sum()),
        "win": d.net.gt(0).mean(),
        "gross": d.gross.mean(),
        "net": d.net.mean(),
        "gap": d.gap.mean(),
        "daytime": d.daytime.mean(),
        "median": d.net.median(),
        "double": d.double.mean(),
        "late": d.late.mean(),
        "status": x.status.value_counts().to_dict(),
        "unresolved": sum(
            t["status"] == "unresolved"
            for o in records
            for mode in ["primary", "late"]
            for t in o[mode].values()
        ),
        "account": accounts["primary"]["summary"],
        "books": {k: y["summary"] for k, y in accounts.items()},
    }
    r["prior"] = {
        "n": int(x.prior.count()),
        "mean": d.prior.mean(),
        "B": d.B_prior.mean(),
    }
    cuts = {
        "before": x.entry < "2022-08-01",
        "after": x.entry >= "2022-08-01",
        "sh": x.code.str.startswith("11"),
        "sz": x.code.str.startswith("12"),
        "overlap": x.overlap,
        "outside": ~x.overlap,
    }
    r["split"] = {k: group(x[v]) for k, v in cuts.items()}
    r["annual"] = {y: group(u) for y, u in x.groupby(x.entry.str[:4])}
    for k in "AB":
        r[k] = compare(x, d, k)
    r["p"] = max(r[k]["p"] for k in "AB")
    return r


def finish(results):
    last = 0
    for j, r in enumerate(sorted(results.values(), key=lambda t: t["p"])):
        last = min(1.0, max(last, r["p"] * (len(results) - j)))
        r["holm"] = last
        r["watch"] = bool(
            r["days"] >= 80
            and r["n"] >= 100
            and r["filled"] / r["n"] >= 0.85
            and r["net"] > 0
            and last <= 0.05
            and not r["unresolved"]
            and r["account"]["after"] > 0
            and all(
                r[k]["diff"] >= 0.0025
                and r[k]["t"] >= 3
                and min(r[k][s] for s in ["trim", "late", "double"]) > 0
                and all(
                    r["split"][s] and r["split"][s][k] > 0
                    for s in ["before", "after", "sh", "sz"]
                )
                for k in "AB"
            )
        )


def run(q, initial=False):
    name = "initial" if initial else "selection"
    prefix = "initial_" if initial else ""
    z = pd.read_csv(
        HERE / (name + ".csv"),
        dtype={"code": str, "id": str, "stock": str},
        float_precision="round_trip",
    )
    assert [v["id"] for v in sample(z)] == [
        t["id"] for t in m.read(HERE / (prefix + "pdf.json"))
    ]
    z = z[z.status == "ok"].copy()
    z["weak"] = z.weak.astype(str).eq("True")
    orders, events = build(z, q)
    accounts = {}
    tests = {}
    for rule in RULES:
        records = [t for t in orders if t["rule"] == rule]
        accounts[rule] = {
            "primary": book(records),
            "late": book(records, "late"),
            "double": book(records, fee=2 * FEE),
        }
        tests[rule] = summary(events[events.rule == rule], records, accounts[rule])
    finish(tests)
    for k, r in tests.items():
        print(
            name,
            k,
            r["n"],
            r["days"],
            *[
                round(v * 100, 4)
                for v in (r["gross"], r["net"], r["A"]["diff"], r["B"]["diff"])
            ],
            r["holm"],
            r["watch"],
        )
    m.write(HERE / (prefix + "results.json"), tests)
    if not initial:
        m.write(HERE / "orders.json.gz", orders)
        m.write(HERE / "accounts.json.gz", accounts)
        events.to_csv(HERE / "events.csv", index=False)


if __name__ == "__main__":
    _, quotes, _, _ = market()
    for original in (True, False):
        run(quotes, original)
