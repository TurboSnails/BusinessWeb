"""Daily cash accounting and clustered event tests."""

from collections import Counter, defaultdict

import numpy as np
import pandas as pd

from events213 import BUDGET, CASH, MODES, D, Q, read, write

DATES = [d for d in D if d >= "2013"]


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
    starts = np.random.default_rng(213).integers(n, size=(9999, (n + 20) // 21))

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


def account(events, mode):
    orders = defaultdict(list)
    for e in events:
        orders[e["entry"]].append(e)
    cash = 1000000
    owned = {}
    pending = defaultdict(float)
    ledger = []
    high = cash
    worst = 0
    skips = Counter()
    transactions = []
    for d in DATES:
        free = cash
        for e in sorted(orders[d], key=lambda e: (-e["amount"], e["code"])):
            k = e["code"]
            if k in owned:
                skips["held"] += 1
                continue
            if free < BUDGET:
                skips["cash"] += 1
                continue
            free -= BUDGET
            tr = e["trades"][mode]
            if not tr["qty"]:
                skips["no_fill"] += 1
                continue
            cash -= tr["cost"]
            owned[k] = [d, tr, tr["buy"]]
            transactions.append([d, k])
        mv = 0
        for k, (entry, tr, last) in list(owned.items()):
            q = tr["qty"]
            if d > entry and d in CASH[k]:
                c, p = CASH[k][d]
                assert p >= d
                pending[p] += c * q
                last -= c
            if tr["end"] == d and not tr["unresolved"]:
                cash += tr["proceeds"]
                del owned[k]
            else:
                b = Q[k]["bars"].get(d)
                if b and b[1] > 0:
                    last = b[1]
                owned[k][2] = last
                mv += q * last
        cash += pending.pop(d, 0)
        receivable = sum(pending.values())
        equity = cash + receivable + mv
        high = max(high, equity)
        dd = equity / high - 1
        worst = min(worst, dd)
        assert cash >= -1e-6
        ledger.append([d, cash, mv, receivable, equity, dd])
    stats = {
        "final": equity,
        "cagr": (equity / 1e6) ** (252 / len(DATES)) - 1,
        "dd": worst,
        "filled": len(transactions),
        "skips": skips,
        "max_due": max(r[3] for r in ledger),
        "mean_exposure": np.mean([r[2] / r[4] for r in ledger]),
    }
    return stats, {"trades": transactions, "daily": ledger}


def row(e):
    t = e["trades"]
    p = e["controls"]
    return dict(
        entry=e["entry"],
        **{x: t["base"][x] for x in ["net", "gross", "raw", "cash"]},
        double=t["double"]["net"],
        tick=t["tick"]["net"],
        opening=t["open"]["net"],
        A=e["nav"],
        B=p["base"]["gross"] if p else None,
        B_net=p["base"]["net"] if p else None,
        B_open=p["open"]["gross"] if p else None,
    )


def compare(z, g):
    u = z.dropna(subset=[g])
    d = u.groupby("entry").mean(numeric_only=True)
    x = d.net - d[g]
    return dict(
        n=len(u),
        days=len(d),
        net=d.net.mean(),
        ctrl=d[g].mean(),
        diff=x.mean(),
        **infer(x),
        before=x[x.index < "2025"].mean(),
        after=x[x.index >= "2025"].mean(),
        trim=x.sort_values().iloc[:-5].mean(),
        double=(d.double - d[g]).mean(),
        tick=(d.tick - d[g]).mean(),
        gross_diff=(d.gross - d[g]).mean(),
        same=(d.net - d.B_net).mean() if g == "B" else None,
        opening=(d.opening - d.B_open).mean() if g == "B" else None,
    )


def summarize(s):
    events = s["events"]
    z = pd.DataFrame([row(e) for e in events])
    d = z.groupby("entry").mean(numeric_only=True)
    n = len(events)
    unresolved = sum(
        t["unresolved"]
        for e in events
        for t in [*e["trades"].values(), *e["controls"].values()]
    )
    return dict(
        n=n,
        days=len(d),
        excluded=s["excluded"],
        unresolved=unresolved,
        fill=sum(e["trades"]["base"]["qty"] > 0 for e in events) / n,
        win=(d.net > 0).mean(),
        **d[["raw", "cash", "gross", "net", "double", "tick", "opening"]]
        .mean()
        .to_dict(),
        A=compare(z, "A"),
        B=compare(z, "B"),
        years=d.groupby(d.index.str[:4]).net.agg(["mean", "size"]).to_dict("index"),
    )


def holm(results):
    p = sorted((max(r["A"]["p"], r["B"]["p"]), rule) for rule, r in results.items())
    prev = 0
    for i, (v, rule) in enumerate(p):
        prev = max(prev, min(1, (len(p) - i) * v))
        r = results[rule]
        r["holm"] = prev
        checks = {
            "count": r["n"] >= 100,
            "days": r["days"] >= 80,
            "pairs": r["B"]["days"] >= 40,
            "fill": r["fill"] >= 0.85,
            "profit": r["net"] > 0,
            "account": r["accounts"]["base"]["final"] > 1e6,
            "resolved": r["unresolved"] == 0,
            "holm": prev <= 0.05,
        }
        for g in "AB":
            a = r[g]
            checks[g + "_t"] = a["t"] is not None and a["t"] >= 3
            for x in ["diff", "before", "after", "trim", "double", "tick"] + (
                ["opening"] if g == "B" else []
            ):
                checks[g + "_" + x] = a[x] > 0
        r["failed"] = [k for k, b in checks.items() if not b]
        r["watch"] = not r["failed"]


def main():
    results = {}
    accounts = {}
    for rule, s in read("events.json.gz").items():
        r = summarize(s)
        accounts[rule] = {}
        r["accounts"] = {}
        for m in MODES:
            r["accounts"][m], accounts[rule][m] = account(s["events"], m)
        results[rule] = r
    holm(results)
    for k, r in results.items():
        print(
            k,
            r["n"],
            r["days"],
            r["net"],
            r["A"]["diff"],
            r["B"]["diff"],
            r["holm"],
            r["accounts"]["base"],
        )
    write("results.json", results)
    write("accounts.json.gz", accounts)


if __name__ == "__main__":
    main()
