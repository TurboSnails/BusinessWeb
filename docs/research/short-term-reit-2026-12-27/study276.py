"""L-276. Prices in mills. Notionals and profits use millionths of yuan."""

import json
import math
from collections import Counter
from fractions import Fraction
from statistics import mean, median

import numpy as np
from source276 import ROOT, read, save

KEYS = ["DL", "DH", "UL", "UH"]
M = 10**6
START = M * M
SLOT = START // 10


def prepare(panel):
    ds = panel["days"]
    book = {}
    for c, tx in panel["tape"].items():
        rows = []
        for d in ds:
            row = tx.get(d)
            o, _h, _l, cl, v, a = row or [0] * 6
            # F10 and notice distribution amounts are per ten units.
            div = panel["divs"][c].get(d, 0)
            ref = (rows[-1]["close"] if rows else 0) - div
            rows.append(
                {
                    "op": o,
                    "v": v,
                    "a": a,
                    "close": cl * 100 if cl else max(ref, 0),
                    "ref": ref,
                    "div": div,
                }
            )
        book[c] = rows
    return ds, book


def signal(rows, t):
    part = rows[t - 24 : t + 1]
    if len(part) != 25 or any(not (r["op"] and r["a"] and r["v"]) for r in part):
        return None
    amount = median(r["a"] for r in part[-20:])
    if amount < 3_000_000:
        return None
    ratio = Fraction(
        part[-1]["close"] + sum(r["div"] for r in part[-5:]), part[-6]["close"]
    )
    v5 = sum(r["v"] for r in part[-5:])
    v20 = sum(r["v"] for r in part[:-5])
    return (
        ratio,
        ("H" if 4 * v5 >= v20 else "L"),
        amount,
        median(r["v"] for r in part[-20:]),
        4 * v5 / v20,
    )


def simulate(q, t, mode="base"):
    i = t + 1 + int(mode == "late")
    due = i + 4
    tick = int(mode == "tick")
    fee = 2 if mode == "double" else 1
    a = q[i]
    limit = a["ref"] * 105 // 10000
    missed = not a["v"] or a["op"] + tick > limit or a["op"] * 100000 >= a["ref"] * 1095
    if missed:
        return {"status": "miss", "start": i, "net": 0.0, "gross": 0.0, "limit": limit}
    price = a["op"] + tick
    div = 0
    for j in range(i + 1, min(due + 11, len(q))):
        z = q[j]
        div += z["div"]
        if j >= due and z["v"] > 0 and z["op"] * 100000 > z["ref"] * 905:
            break
    else:
        j = None
    px = q[j]["op"] - tick if j is not None else 0
    buy = price * (1000 + fee)
    out = px * (1000 - fee) + div * 10
    return {
        "start": i,
        "exit": j,
        "due": due,
        "status": "loss" if j is None else "late" if j > due else "fill",
        "limit": limit,
        "net": 10000 * (out / buy - 1),
        "gross": 10000 * ((px * 1000 + div * 10) / (price * 1000) - 1),
        "buy": buy,
        "out": out,
        "div": div,
    }


def make(ds, book):
    waves = []
    for t in range(ds.index("2022-01-07"), len(ds) - 6, 5):
        rank = {c: z for c, q in book.items() if (z := signal(q, t))}
        n = len(rank)
        wave = {"t": t, "date": ds[t], "n": n, "all": []}
        waves.append(wave)
        if n < 8:
            continue
        for i, c in enumerate(sorted(rank, key=lambda c: (rank[c][0], c))):
            r, h, a, v, vr = rank[c]
            key = "D" + h if i < n // 4 else "U" + h if i >= n - n // 4 else "M"
            q = book[c]
            b = q[t + 1]
            gap = (
                10000 * ((b["op"] * 100 + b["div"]) / q[t]["close"] - 1)
                if b["v"]
                else None
            )
            wave["all"].append(
                dict(
                    code=c,
                    key=key,
                    rank=i + 1,
                    amount=a,
                    volume=v,
                    ratio=vr,
                    prior=float(r - 1) * 10000,
                    gap=gap,
                    **{
                        m: simulate(q, t, m) for m in ["base", "tick", "double", "late"]
                    },
                )
            )
    return waves


def account(ds, book, waves, key):
    cash = peak = START
    receivable = 0
    positions = {}
    events = {w["t"] + 1: w for w in waves}
    exposure = []
    dd = usage = 0
    path = []
    tickets = []
    for i, d in enumerate(ds):
        wave = events.get(i)
        if wave:
            picks = sorted(
                [r for r in wave["all"] if r["key"] == key],
                key=lambda r: (-r["amount"], r["code"]),
            )[: min(10, cash // SLOT)]
            for r in picks:
                c = r["code"]
                x = r["base"]
                o = {"code": c, "date": d, "index": i, "status": x["status"]}
                tickets.append(o)
                if c in positions:
                    o["status"] = "held"
                    continue
                if x["status"] == "miss":
                    continue
                qty = (
                    min(SLOT // (x["limit"] * 1001 * 100), int(r["volume"] // 10000))
                    * 100
                )
                if not qty:
                    o["status"] = "small"
                    continue
                paid = qty * x["buy"]
                assert 0 < paid <= SLOT <= cash
                cash -= paid
                usage = max(usage, qty / book[c][i]["v"])
                o.update(qty=qty, paid=paid, div=0, exit=x["exit"])
                positions[c] = o
        mark = 0
        for c, o in list(positions.items()):
            q = book[c][i]
            if o["index"] < i:
                credit = o["qty"] * q["div"] * 10
                o["div"] += credit
                receivable += credit
            end = o["exit"]
            if end == i or (end is None and i == min(o["index"] + 14, len(ds) - 1)):
                value = o["qty"] * q["op"] * 999 if end is not None else 0
                cash += value
                if end is not None:
                    usage = max(usage, o["qty"] / q["v"])
                o.update(received=value, pnl=value + o["div"] - o["paid"])
                del positions[c]
            else:
                mark += o["qty"] * q["close"] * 10
        nav = mark + cash + receivable
        exposure.append(mark / nav)
        peak = max(nav, peak)
        dd = min(dd, nav / peak - 1)
        if i >= waves[0]["t"]:
            path.append([d, cash, receivable, mark, nav])
    assert not positions and nav == START + sum(r.get("pnl", 0) for r in tickets)
    years = (np.datetime64(ds[-1]) - np.datetime64(path[0][0])).astype(int) / 365.25
    count = sum("qty" in r for r in tickets)
    metrics = {
        "orders": len(tickets),
        "buys": count,
        "rate": count / len(tickets),
        "dd": dd,
        "annual": (nav / START) ** (1 / years) - 1,
        "pnl": (nav - START) / M,
        "div": receivable / M,
        "usage": usage,
        "exposure": mean(exposure[-len(path) :]),
        "status": dict(Counter(r["status"] for r in tickets)),
    }
    return metrics, {"tickets": tickets, "path": path}


def series(waves, k, mode):
    comp = k[0] + ("H" if k[1] == "L" else "L")
    Y = np.full((len(waves), 3), np.nan)
    for i, w in enumerate(waves):
        a = w["all"]
        pick = [r[mode]["net"] for r in a if r["key"] == k]
        if not pick:
            continue
        val = mean(pick)
        other = [r[mode]["gross"] for r in a if r["key"] == comp]
        Y[i, 0:2] = [val, val - mean(r[mode]["gross"] for r in a)]
        if other:
            Y[i, 2] = val - mean(other)
    return Y


def evaluate(Y):
    n = np.isfinite(Y).sum(0)
    means = np.nanmean(Y, 0)
    u = np.nan_to_num((Y - means) / n)
    se = np.sqrt(
        (u * u).sum(0)
        + 2 * sum((1 - h / 5) * (u[h:] * u[:-h]).sum(0) for h in range(1, 5))
    )
    idx = np.random.default_rng(276).integers(
        len(Y), size=(19999, math.ceil(len(Y) / 5))
    )
    take = ((idx[:, :, None] + np.arange(5)) % len(Y)).reshape(19999, -1)[:, : len(Y)]
    z = u[take].sum(1)
    return {
        "n": n.tolist(),
        "avg": means.tolist(),
        "t": (means / se).tolist(),
        "ci": np.quantile(z + means, [0.025, 0.975], axis=0).T.tolist(),
        "p": ((1 + (z >= means - 1e-8).sum(0)) / 20000).tolist(),
    }


def report(waves, k, acct):
    picks = [[r for r in w["all"] if r["key"] == k] for w in waves]
    status = Counter(r["base"]["status"] for p in picks for r in p)
    Y = series(waves, k, "base")
    stats = evaluate(Y)
    stress = {
        mode: np.nanmean(series(waves, k, mode), axis=0).tolist()
        for mode in ["double", "tick", "late"]
    }
    stress["trim"] = [mean(sorted(v[np.isfinite(v)])[:-5]) for v in Y.T]
    years = np.array([int(w["date"][:4]) for w in waves])
    for mode, mask in [("early", years < 2025), ("recent", years >= 2025)]:
        stress[mode] = np.nanmean(Y[mask], 0).tolist()
    annual = {str(y): np.nanmean(Y[years == y], 0).tolist() for y in np.unique(years)}
    same = []
    for i, p in enumerate(picks):
        if not p:
            continue
        allrows = waves[i]["all"]
        others = [r for r in allrows if r["key"][0] == k[0] and r["key"] != k]
        same.append(
            [
                mean(r["base"]["net"] for r in a) if a else np.nan
                for a in [allrows, others]
            ]
        )
    extra = {
        "status": dict(status),
        "opportunities": sum(status.values()),
        "gap": mean(
            mean(r["gap"] for r in p if r["gap"] is not None)
            for p in picks
            if p and any(r["gap"] is not None for r in p)
        ),
        "matchedNet": np.nanmean(
            Y[np.isfinite(Y[:, 0]), :1] - np.array(same), 0
        ).tolist(),
    }
    return dict(account=acct, tests=stats, stress=stress, annual=annual, **extra)


def main():
    panel = read(ROOT / "panel.json.gz")
    ds, book = prepare(panel)
    waves = make(ds, book)
    out = {}
    ledgers = {}
    for k in KEYS:
        a, ledgers[k] = account(ds, book, waves, k)
        out[k] = report(waves, k, a)
    current = 0.0
    for j, k in enumerate(sorted(out, key=lambda k: max(out[k]["tests"]["p"]))):
        r = out[k]
        s = r["tests"]
        current = max(current, min(1.0, (4 - j) * max(s["p"])))
        r["holm"] = current
        r["observe"] = (
            s["n"][0] >= 100
            and s["n"][2] >= 80
            and min(s["avg"]) >= 10
            and min(s["t"]) >= 3
            and current <= 0.05
            and all(min(x) > 0 for x in r["stress"].values())
            and r["account"]["pnl"] > 0
            and r["account"]["rate"] >= 0.90
            and all(
                z["loss"] == 0
                for z in [Counter(r["status"]), Counter(r["account"]["status"])]
            )
        )
        print(k, s["n"], s["avg"], s["t"], current, r["account"]["pnl"], r["status"])
    qc = {
        "first": waves[0]["date"],
        "last": waves[-1]["date"],
        "n": len(waves),
        "skip": sum(not w["all"] for w in waves),
        "counts": sum(len(w["all"]) for w in waves),
    }
    print(qc)
    (ROOT / "results.json").write_text(
        json.dumps({"qc": qc, "rules": out}, indent=1, allow_nan=False) + "\n"
    )
    save("events.json.gz", waves)
    save("books.json.gz", ledgers)


if __name__ == "__main__":
    main()
