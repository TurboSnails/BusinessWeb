"""Same-day ETF round trips. All cash flows are cents, fund prices are mills."""

import sys
from collections import defaultdict
from decimal import Decimal

import numpy as np
import pandas as pd
from fetch338 import CODES, HERE

CLOCK = HERE.parent / "short-term-repo-clock-2026-12-26"
sys.path.insert(0, str(CLOCK))
# isort: split
from clock265 import correction, interest, load, table, write

RULES = [c + s + e for c in CODES for s in "AB" for e in "XY"]
CAPITAL = 11000000
PRINCIPAL = 10000000


def price(x):
    y = Decimal(x) * 1000
    assert y == int(y)
    return int(y)


def candles(src, c, n):
    rows = defaultdict(dict)
    ends = [
        f"{v // 60:02}:{v % 60:02}:00"
        for start in [570, 780]
        for v in range(start + n, start + 121, n)
    ]
    for t, o, cl, h, l, v in src[c + "_" + str(n)]["rows"]:
        d, m = t.split()
        assert m not in rows[d] and m in ends
        rows[d][m] = [price(o), price(cl), price(h), price(l), int(v)]
    return {
        d: [g[i] for i in ends]
        for d, g in rows.items()
        if len(g) == len(ends)
        and all(
            v > 0 and 0 < l <= min(o, cl) <= max(o, cl) <= h
            for o, cl, h, l, v in g.values()
        )
    }


def merge(g):
    return [
        g[0][0],
        g[-1][1],
        max(a[2] for a in g),
        min(a[3] for a in g),
        sum(a[4] for a in g),
    ]


def panel(src, c):
    daily = {r[0]: list(map(price, r[1:5])) for r in src[c + "_240"]["rows"]}
    other = {
        r[0]: list(map(price, r[1:5]))
        for k, v in src.items()
        if k.startswith(c + "_qq")
        for r in v["rows"]
    }
    a = pd.read_csv(CLOCK / "panel.csv.gz")
    assert a.Hdaily.all() and a.day.is_unique and a.day.is_monotonic_increasing
    frames = {n: candles(src, c, n) for n in [60, 30, 5]}
    out = []
    for r in a.itertuples(index=False):
        q = r._asdict()
        day = r.day
        b = frames[60].get(day)
        q["known"] = bool(b)
        q["match"] = bool(b) and daily.get(day) == merge(b)[:4] == other.get(day)
        if b:
            for i, k in enumerate(("open", "bid", "early", "late")):
                for name, y in zip(["O", "C", "H", "L", "V"], b[i], strict=True):
                    q[k + name] = y
        for n in [30, 5]:
            h = frames[n].get(day)
            m = 60 // n
            q["has" + str(n)] = bool(h and b and q["Hhas" + str(n)])
            if not h or not b:
                continue
            g = [merge(h[i : i + m]) for i in range(0, len(h), m)]
            q["same" + str(n)] = g == b
            q["price" + str(n)] = all(x[:4] == y[:4] for x, y in zip(g, b, strict=True))
            for i, key in [(0, "open"), (2, "early"), (3, "late")]:
                q[key + "d" + str(n)] = h[i * m + 1][0]
                if n == 5:
                    q[key + "bad"] = h[i * m][2 if i == 0 else 3]
        out.append(q)
    return pd.DataFrame(out)


def simulate(d, k, mode="base"):
    suffix = {"delay30": "d30", "delay5": "d5", "adverse": "bad"}.get(mode, "O")
    slip = 2 if mode == "double" else 1

    def col(name):
        return d[name].fillna(0).to_numpy(dtype="int64")

    def at(name):
        return col(name + suffix)

    limit = col("openO") - 5
    bought = d.known.to_numpy() & ((col("bidL") < limit) if k[-2] == "B" else True)
    buy = np.where(bought, limit if k[-2] == "B" else at("open") + slip, 0)
    target = bought & (k[-1] == "Y") & (col("earlyH") > buy + 5)
    sell = np.where(
        bought,
        np.where(target, buy + 5, at("early" if k[-1] == "X" else "late") - slip),
        0,
    )
    assert (sell[bought] > 0).all()
    span = col("span")
    delay = "_" + suffix if suffix != "O" else ""
    base = interest(col("H13" + ("" if mode == "adverse" else delay)), span)
    slot = "H14" if k[-1] == "X" else "H15"
    ticks = col(slot + delay)
    assert (ticks > 0).all()
    repo = np.where(bought, interest(ticks, span), base)
    if mode == "blocked":
        repo = np.where(bought, 0, base)
    fees = np.zeros(len(buy), dtype=np.int64)
    if mode == "commission":
        fees = np.where(
            bought,
            np.maximum(500, (buy + 50) // 100) + np.maximum(500, (sell + 50) // 100),
            0,
        )
    if mode == "flat":
        fees = bought.astype("int64") * 1000
    profit = (sell - buy) * 100 - fees
    vol = np.minimum(
        col("openV" if k[-2] == "A" else "bidV"),
        np.where(target | (k[-1] == "X"), col("earlyV"), col("lateV")),
    )
    return d[["day", "usable", "withdraw", "span", "valid", "known", "match"]].assign(
        rule=k,
        mode=mode,
        bought=bought,
        target=target,
        buy=buy,
        sell=sell,
        fees=fees,
        etf=profit,
        repo=repo,
        control=base,
        net=profit + repo - base,
        share=np.where(bought, 1000 / np.maximum(vol, 1), 0),
    )


def cash(book):
    earnings = defaultdict(int)
    principal = defaultdict(int)
    cash = CAPITAL
    low = cash
    out = []
    for r in book.itertuples(index=False):
        for z in [principal, earnings]:
            for due in list(z):
                if due <= r.day:
                    cash += z.pop(due)
        cost = r.buy * 100
        low = min(low, cash - cost)
        cash += r.etf - PRINCIPAL - 100
        low = min(low, cash)
        principal[r.usable] += PRINCIPAL
        earnings[r.withdraw] += r.repo + 100
        out.append(cash)
    final = cash + sum(principal.values()) + sum(earnings.values())
    assert final == CAPITAL + book.etf.sum() + book.repo.sum()
    book["free"] = out
    return {
        "minimum": low / 100,
        "final": final / 100,
        "pendingPrincipal": sum(principal.values()) / 100,
        "pendingInterest": sum(earnings.values()) / 100,
    }


def describe(b):
    x = b.net.to_numpy()
    return {
        "days": len(b),
        "trades": int(b.bought.sum()),
        "target": int(b.target.sum()),
        "base": b.control.sum() / 100,
        "etf": b.etf.sum() / 100,
        "rate": (b.repo - b.control).sum() / 100,
        "gain": x.sum() / 100,
        "bp": x.sum() * 365e4 / CAPITAL / b.span.sum(),
        "wins": int((x > 0).sum()),
        "losses": int((x < 0).sum()),
        "maxShare": b.share.max(),
    }


def inference(x, span, reps=9999):
    n = len(x)
    u = x - x.mean()
    s = u @ u / n + 2 * sum((1 - j / 21) * (u[j:] @ u[:-j]) / n for j in range(1, 21))
    t = x.mean() / np.sqrt(max(s, 1e-20) / n)
    rng = np.random.default_rng(338)
    starts = rng.integers(0, n, (reps, (n + 20) // 21))
    lengths = np.minimum(21, n - np.arange(0, n, 21))

    def sample(v):
        c = np.r_[0, np.cumsum(np.r_[v, v[:21]])]
        return (c[starts + lengths] - c[starts]).sum(axis=1)

    vals = sample(x)
    p = (1 + np.count_nonzero(vals >= 2 * x.sum())) / (1 + reps)
    ci = np.quantile((365e4 / CAPITAL) * vals / sample(span), [0.025, 0.975])
    return {"t": t, "p": p, "ci": ci.tolist()}


def run():
    src = load(HERE / "quotes.json.gz")
    panels = {c: panel(src, c) for c in CODES}
    ledger = pd.read_csv(CLOCK / "ledger.csv.gz")
    books = []
    results = {}
    for k in RULES:
        full = panels[k[:6]]
        d = full[full.valid]
        cases = {"all": simulate(full, k, "all")}
        for mode in [
            "base",
            "double",
            "blocked",
            "flat",
            "commission",
            "delay30",
            "delay5",
            "adverse",
        ]:
            z = (
                d[d.has30]
                if mode == "delay30"
                else d[d.has5]
                if mode in ("delay5", "adverse")
                else d
            )
            cases[mode] = simulate(z, k, mode)
        b = cases["base"]
        assert b.day.tolist() == ledger.day.tolist() and np.array_equal(
            b.control, ledger.H13_cents
        )
        account = cash(b)
        x = b.net.to_numpy()
        stats = inference(x, b.span.to_numpy())
        checks = {name: describe(frame) for name, frame in cases.items()}
        checks.update(
            early=describe(b[b.day < "2025"]),
            late=describe(b[b.day >= "2025"]),
            drop10=describe(b.drop(b.nlargest(10, "net").index)),
            matched=describe(b[b.match]),
        )
        result = {
            "stats": stats,
            "cash": account,
            "checks": checks,
            "years": {year: describe(g) for year, g in b.groupby(b.day.str[:4])},
            "missing": int((~b.known).sum()),
        }
        result["quality"] = {
            str(n): {
                col: int(d.loc[d["has" + str(n)], col + str(n)].sum())
                for col in ["same", "price"]
            }
            for n in (5, 30)
        }
        results[k] = result
        books.extend(cases.values())
    for k, p in correction({k: r["stats"]["p"] for k, r in results.items()}).items():
        r = results[k]
        a = r["checks"]
        s = a["base"]
        r["holm"] = p
        r["watch"] = bool(
            s["days"] >= 750
            and s["trades"] >= 100
            and s["bp"] >= 5
            and r["stats"]["t"] >= 3
            and p <= 0.05
            and r["cash"]["minimum"] >= 0
            and a["delay30"]["days"] >= 250
            and a["delay5"]["days"] >= 60
            and all(
                a[m]["gain"] > 0
                for m in [
                    "early",
                    "late",
                    "drop10",
                    "double",
                    "flat",
                    "matched",
                    "delay30",
                    "delay5",
                    "adverse",
                ]
            )
        )
        print(k, s["trades"], s["gain"], s["bp"], r["stats"]["t"], p, r["watch"])
    table(pd.concat(books), HERE / "ledger.csv.gz")
    write(results, HERE / "results.json")


if __name__ == "__main__":
    run()
