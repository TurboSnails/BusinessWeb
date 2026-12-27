"""Raw quotes, integer cash ledger and post-order realized volume constraint."""

import json
import math
from collections import Counter
from fractions import Fraction
from statistics import mean, median

import numpy as np
from source276 import ROOT, read, save


def lots(v):
    return int(v // 10000) * 100


def check(data, waves):
    ds = data["days"]
    tx = data["tape"]
    dv = data["divs"]
    for w in waves:
        t = w["t"]
        ranks = []
        for c, bars in tx.items():
            hist = [bars.get(d) for d in ds[t - 24 : t + 1]]
            if not all(hist):
                continue
            amt = median(z[5] for z in hist[-20:])
            if amt < 3000000:
                continue
            cash = sum(dv[c].get(d, 0) for d in ds[t - 4 : t + 1])
            metric = Fraction(hist[-1][3] * 100 + cash, hist[-6][3] * 100)
            ranks.append(
                (
                    metric,
                    c,
                    amt,
                    median(z[4] for z in hist[-20:]),
                    mean(z[4] for z in hist[-5:]) >= mean(z[4] for z in hist[:-5]),
                )
            )
        n = len(ranks)
        assert n == w["n"] >= 8
        for j, ((_, c, a, v, h), r) in enumerate(
            zip(sorted(ranks), w["all"], strict=True)
        ):
            k = (
                ("D" if j < n // 4 else "U") + ("H" if h else "L")
                if min(j, n - 1 - j) < n // 4
                else "M"
            )
            assert (c, k, a, v) == (r["code"], r["key"], r["amount"], r["volume"])
            for mode in ("base", "late", "tick", "double"):
                entry = t + 1 + (mode == "late")
                price = tx[c].get(ds[entry])
                diff = int(mode == "tick")
                rate = 2 if mode == "double" else 1
                prev = entry - 1
                while ds[prev] not in tx[c]:
                    prev -= 1
                ref = tx[c][ds[prev]][3] * 100 - sum(
                    dv[c].get(d, 0) for d in ds[prev + 1 : entry + 1]
                )
                if not price or (price[0] + diff) * 10000 > ref * 105:
                    assert r[mode]["status"] == "miss"
                    continue
                exit_day = None
                for idx in range(entry + 4, min(entry + 15, len(ds))):
                    d = ds[idx]
                    if d not in tx[c]:
                        continue
                    prev = idx - 1
                    while ds[prev] not in tx[c]:
                        prev -= 1
                    last = tx[c][ds[prev]][3] * 100 - sum(
                        dv[c].get(x, 0) for x in ds[prev + 1 : idx + 1]
                    )
                    if tx[c][d][0] * 100000 > 905 * last:
                        exit_day = idx
                        break
                assert r[mode]["exit"] == exit_day and exit_day is not None
                dividend = sum(dv[c].get(d, 0) for d in ds[entry + 1 : exit_day + 1])
                net = 10000 * (
                    Fraction(
                        (tx[c][ds[exit_day]][0] - diff) * (1000 - rate) + 10 * dividend,
                        (price[0] + diff) * (1000 + rate),
                    )
                    - 1
                )
                assert abs(float(net) - r[mode]["net"]) < 1e-7
                assert r[mode]["div"] == dividend


def ledger(data, waves, k, constrain, ref=None):
    ds = data["days"]
    tx = data["tape"]
    dv = data["divs"]
    cash = peak = 10**12
    pending = usage = dd = 0
    log = []
    nav = []
    held = {}
    problems = []
    marks = Counter()
    byday = {w["t"] + 1: w for w in waves}
    start = waves[0]["t"]
    for i in range(start, len(ds)):
        d = ds[i]
        if i in byday:
            picks = sorted(
                [r for r in byday[i]["all"] if r["key"] == k],
                key=lambda r: (-r["amount"], r["code"]),
            )
            for r in picks[: min(10, cash // 10**11)]:
                c = r["code"]
                if c in held:
                    continue
                bar = tx[c].get(d)
                lim = (tx[c][ds[i - 1]][3] * 100 - dv[c].get(d, 0)) * 105 // 10000
                if not bar or bar[0] > lim:
                    continue
                planned = min(10**11 // (1001 * lim * 100) * 100, lots(r["volume"]))
                qty = min(planned, lots(bar[4])) if constrain else planned
                if not qty:
                    log.append({"code": c, "entry": d, "planned": planned, "qty": 0})
                    continue
                cost = qty * bar[0] * 1001
                assert cash >= cost
                cash -= cost
                order = {
                    "code": c,
                    "entry": d,
                    "planned": planned,
                    "qty": qty,
                    "left": qty,
                    "cost": cost,
                    "div": 0,
                    "sales": [],
                    "due": i + 4,
                }
                log.append(order)
                held[c] = order
                marks[c] = bar[3] * 100
                usage = max(usage, qty / bar[4])
                if qty > bar[4]:
                    problems.append([d, c, qty, bar[4]])
        value = 0
        for c, z in list(held.items()):
            bar = tx[c].get(d)
            dist = dv[c].get(d, 0)
            ref_price = marks[c] - dist
            if z["entry"] != d:
                credit = z["left"] * dist * 10
                pending += credit
                z["div"] += credit
            marks[c] = bar[3] * 100 if bar else ref_price
            if i >= z["due"] and bar and 100000 * bar[0] > 905 * ref_price:
                qty = min(z["left"], lots(bar[4])) if constrain else z["left"]
                if qty:
                    income = qty * bar[0] * 999
                    cash += income
                    z["sales"].append([i, qty, income])
                    z["left"] -= qty
                    usage = max(usage, qty / bar[4])
                    if qty > bar[4]:
                        problems.append([d, c, qty, bar[4]])
            if not z["left"] or i == min(len(ds) - 1, z["due"] + 10):
                z["residual"] = z["left"] * marks[c] * 10
                z["pnl"] = sum(s[-1] for s in z["sales"]) - z["cost"] + z["div"]
                del held[c]
            else:
                value += z["left"] * marks[c] * 10
        equity = cash + pending + value
        nav.append([d, cash, pending, value, equity])
        peak = max(peak, equity)
        dd = min(dd, equity / peak - 1)
    buys = [r for r in log if r["qty"]]
    assert not held and equity - 10**12 == sum(r["pnl"] for r in buys)
    if ref is not None:
        assert ref["path"] == nav
        for a, b in zip(buys, [z for z in ref["tickets"] if z.get("qty")], strict=True):
            assert (a["code"], a["entry"], a["qty"], a["div"], a["cost"], a["pnl"]) == (
                b["code"],
                b["date"],
                b["qty"],
                b["div"],
                b["paid"],
                b["pnl"],
            )
    return {
        "n": len(buys),
        "smaller": sum(r["qty"] < r["planned"] for r in log),
        "deferred": sum(not r["sales"] or r["sales"][-1][0] > r["due"] for r in buys),
        "residual": sum(r["residual"] for r in buys) / 1e6,
        "unresolved": sum(r["left"] for r in buys),
        "peak": usage,
        "dd": dd,
        "net": (equity - 10**12) / 1e6,
        "issues": problems,
    }, {"log": log, "nav": nav}


def stats(waves, k, target):
    rows = []
    for w in waves:
        a = w["all"]
        b = [r for r in a if r["key"] == k]
        other = [r for r in a if r["key"][0] == k[0] and r["key"] != k]
        val = mean(r["base"]["net"] for r in b) if b else np.nan
        rows.append(
            [
                val,
                val - mean(r["base"]["gross"] for r in a),
                val - mean(r["base"]["gross"] for r in other) if other else np.nan,
                mean(r["base"]["gross"] for r in b) if b else np.nan,
            ]
        )
    Y = np.array(rows)
    n = len(Y)
    starts = np.random.default_rng(276).integers(n, size=(19999, math.ceil(n / 5)))
    for j, y in enumerate(Y[:, :3].T):
        center = np.nanmean(y)
        assert abs(center - target["avg"][j]) < 1e-8
        u = np.nan_to_num(y - center) / np.isfinite(y).sum()
        se = np.linalg.norm(np.convolve(u, np.ones(5))) / math.sqrt(5)
        assert abs(center / se - target["t"][j]) < 1e-7
        blocks = sum(np.roll(u, -a) for a in range(5))
        rem = sum(np.roll(u, -a) for a in range((n - 1) % 5 + 1))
        sample = blocks[starts[:, :-1]].sum(1) + rem[starts[:, -1]]
        assert (
            abs((1 + (sample >= center - 1e-8).sum()) / 20000 - target["p"][j]) < 1e-7
        )
        np.testing.assert_allclose(
            np.percentile(sample, [2.5, 97.5]) + center,
            target["ci"][j],
            rtol=0,
            atol=1e-6,
        )
    return float(np.nanmean(Y[:, 3]))


def main():
    data = read(ROOT / "panel.json.gz")
    ref = read(ROOT / "books.json.gz")
    waves = read(ROOT / "events.json.gz")
    rules = json.loads((ROOT / "results.json").read_text())["rules"]
    check(data, waves)
    out = {}
    ledgers = {}
    for k in rules:
        baseline, _ = ledger(data, waves, k, False, ref[k])
        metrics, ledgers[k] = ledger(data, waves, k, True)
        assert metrics["peak"] <= 0.01
        out[k] = {
            "baseline": baseline,
            "volume": metrics,
            "gross": stats(waves, k, rules[k]["tests"]),
        }
        print(k, out[k]["gross"], baseline["issues"], metrics)
    (ROOT / "audit.json").write_text(json.dumps(out, indent=1, allow_nan=False) + "\n")
    save("volume.json.gz", ledgers)


if __name__ == "__main__":
    main()
