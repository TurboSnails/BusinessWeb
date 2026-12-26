"""Calendar-time inference and a cash-constrained account independent of event weighting."""

from collections import Counter, defaultdict
from datetime import date

import numpy as np
import pandas as pd

from convert227 import DAYS, HERE, NAVD, read, write


def book(rows):
    byday = defaultdict(list)
    for r in rows:
        byday[r["entry"]].append(r)
    cash = 1e6
    busy = {}
    marks = np.zeros(len(NAVD))
    sales = defaultdict(float)
    orders = []
    nav = []
    funding = 0.0
    for i, d in enumerate(NAVD):
        slots = int(cash // 100000)
        for r in sorted(byday[d], key=lambda r: (-r["size"], r["code"])):
            k = r["code"]
            row = {"rule": r["rule"], "entry": d, "code": k, "status": "wait"}
            orders.append(row)
            if busy.get(k, "") >= d:
                row["status"] = "busy"
                continue
            if not slots:
                row["status"] = "cash"
                continue
            slots -= 1
            if not r["filled"]:
                row["status"] = "no_fill"
                continue
            end = r["end"]
            busy[k] = end
            cash -= r["paid"]
            sales[end] += r["receipt"]
            marks[i : i + len(r["marks"])] += np.array(r["marks"]) * r["units"]
            carry = (
                r["paid"]
                * 0.02
                * (date.fromisoformat(end) - date.fromisoformat(d)).days
                / 365
            )
            funding += carry
            row.update(status="fill", pnl=r["receipt"] - r["paid"], funding=carry)
        assert cash >= 0
        cash += sales[d]
        nav.append([d, cash, marks[i], cash + marks[i]])
    eq = np.r_[1e6, [x[-1] for x in nav]]
    years = (date.fromisoformat(NAVD[-1]) - date.fromisoformat(NAVD[0])).days / 365.25
    assert (
        eq[-1] == cash and abs(cash - 1e6 - sum(r.get("pnl", 0) for r in orders)) < 1e-5
    )
    return (
        {
            "profit": cash - 1e6,
            "cagr": (cash / 1e6) ** (1 / years) - 1,
            "dd": min(eq / np.maximum.accumulate(eq) - 1),
            "after": cash - 1e6 - funding,
            "counts": dict(Counter(r["status"] for r in orders)),
        },
        orders,
        nav,
    )


def infer(x):
    mu = x.mean()
    s = x.reindex(DAYS)
    assert s.count() == len(x)
    if len(x) <= 10:
        return {"mean": mu, "p": 1.0, "t": None}
    n = len(s)
    a = s.notna().astype(float).to_numpy()
    v = (s - mu).fillna(0.0).to_numpy()
    se = np.linalg.norm(np.convolve(v, np.ones(21))) / np.sqrt(21) / len(x)
    starts = np.random.default_rng(227).integers(n, size=(9999, (n + 20) // 21))

    def total(w):
        cs = np.r_[0, w, w[:21]].cumsum()
        length = np.minimum(21, n - np.arange(starts.shape[1]) * 21)
        return (cs[starts + length] - cs[starts]).sum(1)

    count = total(a)
    b = total(v)[count > 0] / count[count > 0]
    return {
        "mean": mu,
        "t": mu / se,
        "p": (1 + int((b >= mu).sum())) / (len(b) + 1),
        "ci": np.quantile(mu + b, [0.025, 0.975]).tolist(),
        "empty": 9999 - len(b),
    }


def comparison(f, base):
    z = f.net - f[base]
    a = z.groupby(f.entry).mean()
    out = infer(a)
    out.update(
        before=a[a.index < "2021"].mean(),
        after=a[a.index >= "2021"].mean(),
        trim=a.sort_values().iloc[:-10].mean(),
    )
    for field in ("double", "late", "fail"):
        out[field] = (f[field] - f[base]).groupby(f.entry).mean().mean()
    for k, venue in [("11", "sh"), ("12", "sz")]:
        u = z[f.code.str.startswith(k)]
        out[venue] = u.groupby(f.entry).mean().mean() if len(u) else None
    return out


def components(z):
    # Use the same denominator for all legs, including fees and rounding.
    g = z[z.converted].copy()
    g["initial"] = g.units * g.stock_open / g.paid - 1
    g["regular"] = g.units * (g.stock_close - g.stock_open) / g.paid
    g["night"] = g.units * (g.sell - g.stock_close) / g.paid
    g["cost"] = -g.units * g.sell * 0.0025 / g.paid
    cols = ["initial", "regular", "night", "cost"]
    assert max(abs(g[cols].sum(axis=1) - g.net)) < 1e-10
    g["lost"] = g.open_discount <= 0
    g["below_one"] = g.open_discount < 0.01
    g["cb_gap"] = g.buy / g.prev_cb - 1
    cols += [
        "net",
        "prev_discount",
        "open_discount",
        "close_discount",
        "prior_gap",
        "cb_gap",
        "day_stock",
        "overnight",
        "lost",
        "below_one",
    ]
    m = g.groupby("entry")[cols].mean()
    return dict(
        n=len(g),
        days=len(m),
        lost_count=int(g.lost.sum()),
        below_one_count=int(g.below_one.sum()),
        **m.mean().to_dict(),
    )


def holm(vals):
    running = 0.0
    result = {}
    for i, k in enumerate(sorted(vals, key=vals.get)):
        running = max(running, min(1.0, (len(vals) - i) * vals[k]))
        result[k] = running
    return result


def main():
    data = read(HERE / "orders.json.gz")
    report = {}
    navs = []
    orders = []
    daily = []
    for key in "UO":
        rows = [r for r in data if r["rule"] == key]
        f = pd.DataFrame(rows)
        f["cash"] = 0.0
        f["win"] = f.net > 0
        means = f.groupby("entry")[
            ["net", "bond", "fail", "late", "double", "oracle", "filled", "win"]
        ].mean()
        daily.append(means.reset_index().assign(rule=key))
        acc, t, nav = book(rows)
        navs.append(
            pd.DataFrame(nav, columns=["day", "cash", "marks", "nav"]).assign(rule=key)
        )
        orders.extend(t)
        tests = {name: comparison(f, name) for name in ("cash", "bond")}
        report[key] = {
            "n": len(f),
            "days": len(means),
            "codes": f.code.nunique(),
            "counts": f.status.value_counts().to_dict(),
            "fill": f.filled.mean(),
            "blocked": int(f.blocked.sum()),
            "bad": int(f.bad.sum()),
            "adjust": int(f.adjust.sum()),
            "account": acc,
            "tests": tests,
            "p": max(v["p"] for v in tests.values()),
            "averages": means.mean().to_dict(),
            "split": components(f),
            "annual": means.groupby(means.index.str[:4]).net.mean().to_dict(),
            "signal_days": means.groupby(means.index.str[:4]).size().to_dict(),
        }
    for key, p in holm({k: v["p"] for k, v in report.items()}).items():
        a = report[key]
        a["holm"] = p
        checks = {
            "sample": a["n"] >= 100 and a["days"] >= 80,
            "fill": a["fill"] >= 0.8,
            "adjustment": not a["adjust"],
            "exit": not a["bad"],
            "account": a["account"]["after"] > 0,
            "holm": p <= 0.05,
            "conversion_verified": False,
        }
        for k, t in a["tests"].items():
            checks[k + "_level"] = bool(t["mean"] >= 0.0025 and (t["t"] or 0) >= 3)
            for field in ("before", "after", "sh", "sz", "trim", "double", "late"):
                checks[k + "_" + field] = bool((t[field] or 0) > 0)
        a.update(
            checks={k: bool(v) for k, v in checks.items()}, watch=all(checks.values())
        )
    write(HERE / "results.json", report)
    pd.concat(navs).to_csv(HERE / "balances.csv", index=False)
    pd.DataFrame(orders).to_csv(HERE / "account.csv", index=False)
    pd.concat(daily).to_csv(HERE / "daily.csv", index=False)
    for k, r in report.items():
        print(k, {s: v for s, v in r.items() if s != "checks"})


if __name__ == "__main__":
    main()
