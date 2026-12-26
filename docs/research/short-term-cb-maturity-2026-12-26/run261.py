"""Last tradable day or five sessions before, no later information in orders."""

import json
from collections import Counter, defaultdict
from datetime import date, timedelta
from math import floor
from statistics import mean

import numpy as np

from fetch261 import DS, HERE, IX, load, m, read, save

Q = read(HERE / "quotes.json.gz")
TERMS = load("terms.csv")
FEE = 0.0015
FAC = 0.02 / 365
MODES = ["base", "double", "close"]
CAP = 1_000_000
BUD = 100_000


def calc(r, k, mode):
    fee = 2 * FEE if mode == "double" else FEE
    t = r["last"]
    d = r["entry"]
    prices = Q[r["code"]]
    prev = prices.get(DS[IX[d] - 1])
    g = float(r["gross"])
    n = round(100 + 0.8 * (g - 100), 4)
    val = n if k == "B" else g
    reserve = 15 if k in "AB" else 22
    p = prices.get(d)
    actual = float(r["personal"] or n)
    out = {
        "rule": k,
        "mode": mode,
        "code": r["code"],
        "name": r["name"],
        "entry": d,
        "last": t,
        "gross": g,
        "forecast": n,
        "personal": actual,
        "explicit": bool(r["personal"]),
        "limit": 0.0,
        "price": 0.0,
        "exit_price": 0.0,
        "end": "",
        "reason": "",
        "qty": 0,
        "participation": 0.0,
        "exposure": 0,
        "days": 0,
        "cost": 0.0,
        "profit": 0.0,
        "rf": 0.0,
        "net": 0.0,
        "excess": 0.0,
        "pretax": 0.0,
        "formula": 0.0,
        "account": False,
    }
    if not prev or not prev[3] or abs(prev[1] / prev[3] - 1) > 0.005:
        return dict(out, reason="prior")
    limit = min(
        floor(1000 * val / (1 + FEE) / (1 + reserve * FAC)),
        m.mill(prev[1]) * 105 // 100,
    )
    out["limit"] = limit / 1000
    if not p:
        return dict(out, reason="missing")
    op = p[int(mode == "close")]
    out["price"] = op
    if m.mill(op) > limit or m.mill(op) >= m.bound(prev[1], True):
        return dict(out, reason="limit")
    qty = int(BUD / (limit / 1000 * (1 + FEE) * 10)) * 10
    end = max(
        date.fromisoformat(t) + timedelta(days=15), date.fromisoformat(r["pay"] or t)
    )
    ret = actual if r["result"] else 0
    reason = "paid" if ret else "unknown"
    pre = g if ret else 0
    fixed = n if ret else 0
    v = qty / p[2]
    if k == "C":
        b = prices.get(t)
        ref = prices.get(DS[IX[t] - 1])
        if b and ref and m.mill(b[0]) > m.bound(ref[1], False):
            end = date.fromisoformat(t)
            ret = pre = fixed = b[0] * (1 - fee)
            reason = "sold"
            v = max(v, qty / b[2])
    days = (end - date.fromisoformat(d)).days
    cost = op * (1 + fee)
    rf = FAC * days
    net = ret / cost - 1
    out.update(
        exit_price=ret,
        qty=qty,
        end=str(end),
        reason=reason,
        participation=v,
        exposure=ret * qty,
        days=days,
        cost=cost * qty,
        profit=(ret - cost) * qty,
        rf=cost * qty * rf,
        net=net,
        excess=net - rf,
        pretax=pre / cost - 1 - rf,
        formula=fixed / cost - 1 - rf,
    )
    return out


def account(rows):
    cash = CAP
    orders = []
    trace = []
    for d in sorted({r[i] for r in rows for i in ["entry", "end"] if r[i]}):
        budget = int(cash // BUD)
        today = sorted([r for r in rows if r["entry"] == d], key=lambda r: r["code"])
        for r in today[:budget]:
            if not r["qty"]:
                continue
            cash -= r["cost"]
            assert cash >= 0
            orders.append(r)
            r["account"] = True
        credit = sum(r["exposure"] for r in orders if r["end"] == d)
        cash += credit
        trace.append(
            {
                "rule": rows[0]["rule"],
                "mode": rows[0]["mode"],
                "day": d,
                "credited": credit,
                "cash": cash,
                "locked": sum(r["cost"] for r in orders if r["end"] > d),
            }
        )
    assert abs(cash - CAP - sum(x["profit"] for x in orders)) < 1e-5
    return orders, trace


def stat(rows):
    by = defaultdict(list)
    for r in rows:
        by[r["entry"]].append(r)
    s = {
        k: mean(mean(v[k] for v in g) for g in by.values())
        for k in ("net", "excess", "pretax", "formula")
    }
    dates = {k: mean(x["excess"] for x in g) for k, g in by.items()}
    n = len(dates)
    v = np.zeros(46)
    w = np.zeros(46)
    for d, x in dates.items():
        j = (int(d[:4]) - 2023) * 12 + int(d[5:7]) - 1
        assert 0 <= j < 46
        v[j] += x
        w[j] += 1
    z = v - w * s["excess"]
    var = z @ z + 2 * sum((1 - i / 3) * (z[i:] @ z[:-i]) for i in (1, 2))
    t = float(v.sum() / np.sqrt(var)) if var > 0 else None
    gen = np.random.default_rng(261)
    idx = (gen.integers(0, 46, size=(19999, 16, 1)) + np.arange(3)).reshape(19999, -1)[
        :, :46
    ] % 46
    weights = w[idx].sum(axis=1)
    null = z[idx].sum(axis=1) / np.maximum(weights, 1)
    p = (1 + int((null >= s["excess"] - 1e-14).sum())) / 20000
    s.update(
        n=len(rows),
        days=n,
        t=t,
        p=p,
        empty=int(sum(weights == 0)),
        early=mean(x for d, x in dates.items() if d < "2025"),
        late=mean(x for d, x in dates.items() if d >= "2025"),
        reasons=dict(Counter(x["reason"] for x in rows)),
    )
    return s


def summarize(rows):
    s = stat(rows)
    orders, trace = account(rows)
    vals = [x["profit"] - x["rf"] for x in orders]
    s.update(
        fills=len(orders),
        months=len({x["entry"][:7] for x in orders}),
        cash_skip=sum(x["qty"] > 0 and not x["account"] for x in rows),
        profit=sum(x["profit"] for x in orders),
        after=sum(vals),
        drop3=sum(sorted(vals)[:-3]),
        worst=min(vals, default=0),
        best=max(vals, default=0),
        wipe=sum(vals) - max([x["exposure"] for x in orders], default=0),
        participation=max([x["participation"] for x in orders], default=0),
        wins=sum(x > 0 for x in vals),
        explicit=sum(x["explicit"] for x in orders),
        over1=sum(x["participation"] > 0.01 for x in orders),
        locked=max(x["locked"] for x in trace),
    )
    return s, trace


def main():
    paid = {x["code"]: x["id"] if int(x["paid"]) else "" for x in load("outcomes.csv")}
    stats = {}
    trades = []
    books = []
    annual = []
    stress = []
    for k in "ABCD":
        stats[k] = {}
        for mode in MODES:
            source = [r for r in TERMS if int(r["lead"]) == (0 if k in "AB" else 5)]
            rows = [calc(x, k, mode) for x in source if x["status"] == "ok"]
            s, trace = summarize(rows)
            trades.extend(rows)
            books.extend(trace)
            stats[k][mode] = s
            if mode == "base":
                stress.extend(
                    calc(dict(x, result=paid[x["code"]]), k, mode)
                    for x in source
                    if x["status"] == "public_risk"
                )
                for y in sorted({r["entry"][:4] for r in rows}):
                    sub = [r for r in rows if r["entry"][:4] == y]
                    filled = [r for r in sub if r["account"]]
                    annual.append(
                        {
                            "rule": k,
                            "year": y,
                            "n": len(sub),
                            "fills": len(filled),
                            "profit": sum(r["profit"] for r in filled),
                            "after": sum(r["profit"] - r["rf"] for r in filled),
                        }
                    )
    running = 0
    for i, k in enumerate(sorted(stats, key=lambda key: stats[key]["base"]["p"])):
        s = stats[k]["base"]
        running = max(running, min(1, s["p"] * (4 - i)))
        s["holm"] = running
        s["watch"] = bool(
            s["fills"] >= 40
            and s["months"] >= 24
            and s["t"] is not None
            and s["t"] >= 3
            and running <= 0.05
            and min(
                s["after"],
                s["drop3"],
                s["early"],
                s["late"],
                *(stats[k][mode]["excess"] for mode in MODES),
            )
            > 0
            and not s["reasons"].get("unknown")
            and s["explicit"] == s["fills"]
        )
        print(
            k,
            {
                f: round(s[f], 6) if isinstance(s[f], float) else s[f]
                for f in (
                    "n",
                    "days",
                    "fills",
                    "months",
                    "wins",
                    "profit",
                    "after",
                    "excess",
                    "pretax",
                    "formula",
                    "holm",
                    "watch",
                    "reasons",
                )
            },
        )
    save("trades.csv", trades)
    save("ledger.csv", books)
    save("annual.csv", annual)
    save("warnings.csv", stress)
    (HERE / "results.json").write_text(
        json.dumps(stats, indent=2, allow_nan=False) + "\n"
    )


if __name__ == "__main__":
    main()
