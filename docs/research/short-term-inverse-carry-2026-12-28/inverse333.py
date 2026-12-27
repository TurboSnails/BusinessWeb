"""Inverse cash-flows in coin with executable order sizing at an earlier reference."""

import json
from datetime import timedelta
from math import ceil, floor, isfinite

import numpy as np
import pandas as pd
from data333 import FACE, HERE, PERIODS, TIMES, data, panel, windows
from inference333 import blocks, infer

TICKS = {"BTC": 100000, "ETH": 10000}
MODES = ("normal", "double", "delay", "wider", "simultaneous")


def execute(c, r, capital=10000.0, cost=1, allow_delay=False):
    if not isfinite(r.S) or not (allow_delay or isfinite(r.S1)):
        return None
    delayed = not isfinite(r.S1)
    sale = r.fallback if delayed else r.S1
    salevol = r.fallbackVol if delayed else r.S1Vol
    contracts = floor(capital * 0.35 / FACE[c])
    D = FACE[c] * contracts
    q = ceil(D / r.ref * TICKS[c]) / TICKS[c]
    spot = 0.00115 * cost
    fee = 0.00065 * cost
    spent = q * r.S * (1 + spot)
    startcoin = q - D * fee / r.F
    assert contracts > 0 and capital >= spent and startcoin >= 0.5 * D / r.F
    funding = D * r.flow
    endcoin = startcoin + D * (1 / r.F1 - 1 / r.F) + funding - D * fee / r.F1
    sold = floor(endcoin * TICKS[c]) / TICKS[c]
    assert sold > 0
    cash = sold * sale * (1 - spot)
    interest = funding * sale
    basis = D * (sale / r.F1 - r.S / r.F)
    mismatch = (q - D / r.F) * (sale - r.S)
    dust = (endcoin - sold) * sale
    fees = spot * (q * r.S + sold * sale) + fee * D * (1 / r.F + 1 / r.F1) * sale
    pnl = cash - spent
    assert abs(pnl - (interest + basis + mismatch - fees - dust)) < 1e-8
    fixed = q - D / r.F + D * r.neg - fee * D * (1 / r.F + 1 / r.F1)
    buffer = 1 + min(fixed * r.high, fixed * r.low) / D
    peak = max(q / r.SVol, contracts / r.FVol, contracts / r.F1Vol, sold / salevol)
    return {
        "contracts": contracts,
        "face": D,
        "buyCoin": q,
        "sellCoin": sold,
        "exitPrice": sale,
        "delayed": delayed,
        "capital": capital,
        "paid": spent,
        "pnl": pnl,
        "net": pnl / capital,
        "fees": fees,
        "basis": basis,
        "mismatch": mismatch,
        "funding": interest,
        "dust": dust,
        "reserve": buffer,
        "volume": peak,
        "nav": capital + pnl,
        "charged": pnl - capital * 0.04 * 10 / 365,
        "proxyDiff": D * (r.proxy - r.flow) * sale,
    }


def account(c, w, cost):
    last = None
    nav = 10000.0
    orders = []
    skipped = []
    for r in w[w.active].itertuples():
        if last is not None and r.Index <= last:
            continue
        trade = execute(c, r, nav, cost, True)
        if trade is None:
            skipped.append(str(r.Index.date()))
            continue
        nav = trade["nav"]
        last = r.Index + timedelta(days=10)
        orders.append({"day": str(r.Index.date()), "exit": str(last.date()), **trade})
    if not orders:
        return orders, {"n": 0, "skipped": skipped, "profit": 0}
    a = pd.DataFrame(orders)
    curve = np.r_[10000.0, a.nav.to_numpy()]
    return orders, dict(
        n=len(a),
        skipped=skipped,
        profit=nav - 10000,
        charged=float(a.charged.sum()),
        drawdown=float((curve / np.maximum.accumulate(curve) - 1).min()),
        win=int(a.pnl.gt(0).sum()),
        worst=float(a.pnl.min()),
        minus5=float(a.pnl.sum() - a.pnl.nlargest(5).sum()),
        minReserve=float(a.reserve.min()),
        overOne=int((a.volume > 0.01).sum()),
        maxVolume=float(a.volume.max()),
        delayed=int(a.delayed.sum()),
        laterN=int((a.day >= "2023").sum()),
        laterProfit=float(a.loc[a.day >= "2023", "pnl"].sum()),
        last=a.day.iloc[-1],
        **{
            k: float(a[k].sum())
            for k in ("funding", "basis", "fees", "mismatch", "dust", "proxyDiff")
        },
    )


def compare(q):
    a = q.loc[q.active, "net"]
    b = q.loc[~q.active, "net"]
    return {
        "n": len(a),
        "other": len(b),
        "mean": float(a.mean()) if len(a) else None,
        "control": float(b.mean()) if len(b) else None,
        "delta": float(a.mean() - b.mean()) if len(a) and len(b) else None,
    }


def analyze(c, d, m, period, idx):
    days = PERIODS[period]
    modes = {}
    trades = []
    summaries = {}
    for mode in MODES:
        w = windows(d, m, days, mode if mode in TIMES else "normal")
        fee = 2 if mode == "double" else 1
        book, summary = account(c, w, fee)
        trades.extend({"coin": c, "period": period, "mode": mode, **r} for r in book)
        events = [
            {"day": r.Index, "active": r.active, **trade}
            for r in w.itertuples()
            if (trade := execute(c, r, cost=fee))
        ]
        q = pd.DataFrame(events).set_index("day")
        modes[mode] = q
        summaries[mode] = {"events": compare(q), "book": summary}
    z = modes["normal"]
    active = z[z.active]
    result = {
        "modes": summaries,
        "days": len(days) - 10,
        "complete": len(z),
        "triggered": int(w.active.sum()),
    }
    if period == "main":
        a, b = infer(z, idx)
        checks = {
            "pre": compare(z[z.index.year < 2023]),
            "post": compare(z[z.index.year >= 2023]),
            "drop5": compare(z.drop(active.net.nlargest(5).index)),
            "double": summaries["double"]["events"],
            "delay": summaries["delay"]["events"],
        }
        yearly = {}
        for y in z.index.year.unique():
            checks["omit" + str(y)] = compare(z[z.index.year != y])
            yearly[str(y)] = compare(z[z.index.year == y])
        books = [summaries[k]["book"] for k in ("normal", "delay", "double")]
        gates = {
            "sample": len(active) >= 100
            and min(checks[k]["n"] for k in ("pre", "post")) >= 25
            and books[0]["n"] >= 25,
            "size": min(a["mean"], b["mean"]) >= 0.0005,
            "t": min(a["t"], b["t"]) >= 3,
            "stability": all(min(v["mean"], v["delta"]) > 0 for v in checks.values()),
            "profit": all(t["profit"] > 0 for t in books) and books[0]["minus5"] > 0,
            "execution": not books[0]["delayed"]
            and min(t["minReserve"] for t in books) >= 0.05,
        }
        result.update(
            net=a,
            spread=b,
            p=max(a["p"], b["p"]),
            checks=checks,
            yearly=yearly,
            gates=gates,
        )
    return result, trades, pd.concat(modes, names=["mode", "day"])


def run():
    idx = blocks()
    z = panel()
    results = {}
    orders = []
    frames = {}
    for c in FACE:
        d, m, stats = data(z, c)
        results[c] = {"data": stats}
        for period in PERIODS:
            r, book, events = analyze(c, d, m, period, idx)
            results[c][period] = r
            orders.extend(book)
            frames[c, period] = events
    high = 0
    for i, c in enumerate(sorted(FACE, key=lambda k: results[k]["main"]["p"])):
        r = results[c]["main"]
        high = max(high, min(1, (2 - i) * r["p"]))
        r["holm"] = high
        r["watch"] = all(r["gates"].values()) and high <= 0.05
        print(c, r["net"], r["spread"], r["holm"], r["gates"], r["watch"])
    for name, df in [
        ("orders", pd.DataFrame(orders)),
        (
            "events",
            pd.concat(frames, names=["coin", "period", "mode", "day"]).reset_index(),
        ),
    ]:
        df.to_csv(
            HERE / (name + ".csv.gz"),
            index=False,
            compression={"method": "gzip", "mtime": 0},
        )
    (HERE / "results.json").write_text(
        json.dumps(results, indent=2, allow_nan=False, default=float) + "\n"
    )


if __name__ == "__main__":
    run()
