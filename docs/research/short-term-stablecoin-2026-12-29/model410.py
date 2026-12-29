"""Kraken secondary-market, unlevered USD accounts. Timestamps are bar starts."""

import hashlib
import json
import math
import sys
from datetime import UTC, datetime
from pathlib import Path
from statistics import fmean, median

import numpy as np
import pandas as pd
from source410 import ROOT, TICKERS

HOUR = 3600
START = 1514764800
END = 1790812800


def dt(t):
    return datetime.fromtimestamp(int(t), UTC).strftime("%Y-%m-%d %H:%M")


def ym(t):
    d = datetime.fromtimestamp(int(t), UTC)
    return d.year * 12 + d.month


def read(work, k):
    name = k + "USD_5.csv"
    path = work / name
    sizes = json.loads((ROOT / "sources.json").read_text())["files"]
    assert hashlib.sha256(path.read_bytes()).hexdigest() == next(
        s["sha256"] for s in sizes if s["name"] == name
    )
    arr = pd.read_csv(
        path,
        names=["t", "op", "hi", "lo", "close", "vol", "count"],
        float_precision="round_trip",
    )
    d = arr[(arr.t >= START) & (arr.t < END)]
    assert not d.isna().any().any() and (d.t % 300 == 0).all()
    assert (np.diff(d.t) > 0).all()
    assert (
        (d.lo > 0)
        & (d.hi >= d.op)
        & (d.hi >= d.close)
        & (d.lo <= d.op)
        & (d.lo <= d.close)
        & (d.vol > 0)
        & (d["count"] > 0)
    ).all()
    return d.to_numpy()


def market(price, sell=False, mult=1):
    direction = -1 if sell else 1
    return price * (1 + direction * 0.002 * mult) * (1 + direction * 0.0005 * mult)


def trade(a, i, limit=1.0):
    t, ask, _, _, _, volume, _ = a[i]
    end = t + 72 * HOUR
    j = int(a[:, 0].searchsorted(end))
    hits = np.flatnonzero(a[i + 1 : j, 2] > limit)
    target = bool(len(hits))
    if target:
        j = i + 1 + int(hits[0])
    lost = j == len(a) or a[j, 0] > end + 24 * HOUR
    if lost:
        j = int(a[:, 0].searchsorted(end + 24 * HOUR, side="right")) - 1
    out_t = end + 24 * HOUR if lost else a[j, 0]
    px = 0 if lost else (1.0 if target else a[j, 1])

    def pnl(mult):
        return (px * (1 - 0.002 * mult) if target else market(px, True, mult)) / market(
            ask, False, mult
        ) - 1

    low = float(a[i : j + int(target or lost), 3].min())
    paid = market(ask)
    size = 1000 / paid
    return {
        "entry": dt(t),
        "exit": dt(out_t),
        "buy": float(ask),
        "sell": float(px),
        "reason": "missing" if lost else "target" if target else "timeout",
        "hours": (out_t - t) / HOUR,
        "net": pnl(1),
        "double": pnl(2),
        "gross": px / ask - 1,
        "low": low,
        "mark": market(low, True) / paid - 1,
        "buyShare": size / volume,
        "sellShare": None if lost else size / a[j, 5],
        "thin": bool(lost or min(volume, a[j, 5]) < size * 100),
    }, int(out_t)


def run(a, limit=1.0, cutoff=None):
    if cutoff is None:
        cutoff = min(a[-1, 0] + 300, END) - 97 * HOUR
    times = a[:, 0]
    above = np.flatnonzero(a[:, 4] >= 0.999)
    drops = np.flatnonzero(a[:, 4] < 0.99)
    cursor = 0
    orders = []
    while cursor < len(a):
        j = above.searchsorted(cursor)
        if j == len(above):
            break
        q = drops.searchsorted(above[j] + 1)
        if q == len(drops):
            break
        idx = drops[q]
        t = int(times[idx])
        if t > cutoff:
            break
        order = {"signal": dt(t), "price": a[idx, 4], "month": ym(t)}
        orders.append(order)
        i = int(times.searchsorted(t + 600))
        if i == len(times) or times[i] != t + 600:
            order.update(reason="miss")
            cursor = i
        else:
            info, end = trade(a, i, limit)
            order.update(info)
            cursor = int(times.searchsorted(end, side="right"))
        late = int(times.searchsorted(t + 2400))
        order["delay"] = (
            trade(a, late)[0]["net"]
            if late < len(times) and times[late] == t + 2400
            else 0.0
        )
    return orders


def account(rows):
    equity = peak = 1000.0
    draw = stress = 0.0
    for r in rows:
        if r["reason"] == "miss":
            continue
        stress = min(stress, equity * (1 + r["mark"]) / peak - 1)
        equity *= 1 + r["net"]
        peak = max(peak, equity)
        draw = min(draw, equity / peak - 1)
        r.update(balance=equity)
    return {"end": equity, "dd": draw, "lowDD": min(draw, stress)}


def hac(values):
    x = np.asarray(values)
    diff = x - x.mean()
    var = diff @ diff + 2 * sum((1 - i / 4) * (diff[i:] @ diff[:-i]) for i in (1, 2, 3))
    t = float(x.sum() / math.sqrt(var)) if var > 0 else 0.0
    return {"t": t, "p": math.erfc(t / math.sqrt(2)) / 2}


def mean(xs):
    return fmean(xs) if xs else None


def summary(a, orders, strict):
    live = [r for r in orders if r["reason"] != "miss"]
    net = [r["net"] for r in live]
    best = None
    months = {
        m: 0.0 for m in range(ym(a[0, 0]), ym(min(END, a[-1, 0] + 300) - 97 * HOUR) + 1)
    }
    for r in live:
        months[r["month"]] += r["net"]
    active = sorted({r["month"] for r in live})
    if active:
        m = max(active, key=months.get)
        best = next(x["signal"][:7] for x in live if x["month"] == m)
    pos = [x for x in net if x > 0]
    return dict(
        first=dt(a[0, 0]),
        last=dt(a[-1, 0]),
        bars=len(a),
        signals=len(orders),
        n=len(live),
        months=len(months),
        active=len(active),
        targets=sum(r["reason"] == "target" for r in live),
        lost=sum(r["reason"] == "missing" for r in live),
        wins=len(pos),
        win=mean([x > 0 for x in net]),
        profit=median(pos) if pos else None,
        worst=min(net, default=None),
        median=median(net) if net else None,
        net=mean(net),
        gross=mean([r["gross"] for r in live]),
        hours=mean([r["hours"] for r in live]),
        thin=sum(r["thin"] for r in live),
        double=mean([r["double"] for r in live]),
        strict=mean([r["net"] for r in strict if r["reason"] != "miss"]),
        strictN=sum(r["reason"] != "miss" for r in strict),
        strictEnd=account(strict)["end"],
        delayed=mean([r["delay"] for r in orders]),
        best=best,
        trim=mean([r["net"] for r in live if r["signal"][:7] != best]),
        pre=mean([r["net"] for r in live if r["signal"] < "2023"]),
        post=mean([r["net"] for r in live if r["signal"] >= "2023"]),
        **account(orders),
        **hac(list(months.values())),
    )


def main(work):
    result = {}
    for k in TICKERS:
        a = read(work, k)
        orders = run(a)
        strict = run(a, 1.001)
        s = summary(a, orders, strict)
        result[k] = {"summary": s, "orders": orders, "strict": strict}
        print(k, s["signals"], s["n"], s["net"], s["end"], flush=True)
    prev = 0
    for i, k in enumerate(sorted(result, key=lambda x: result[x]["summary"]["p"])):
        s = result[k]["summary"]
        prev = s["holm"] = min(1.0, max(prev, s["p"] * (4 - i)))
        s["observe"] = bool(
            s["n"] >= 50
            and s["active"] >= 24
            and s["net"] >= 0.002
            and s["t"] >= 3
            and prev <= 0.05
            and s["end"] > 1000
            and s["lowDD"] > -0.10
            and s["thin"] <= s["n"] * 0.1
            and all(
                s[x] is not None and s[x] > 0
                for x in ["pre", "post", "trim", "double", "strict", "delayed"]
            )
        )
    (ROOT / "results.json").write_text(
        json.dumps(result, indent=2, allow_nan=False) + "\n"
    )


if __name__ == "__main__":
    main(Path(sys.argv[1]))
