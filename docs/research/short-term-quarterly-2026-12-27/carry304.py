"""Fixed expiry, equal-quantity spot and delivery legs with directional volume caps."""

import json
import math

import numpy as np
import pandas as pd

from fetch304 import HERE, calendar_days

DATES = [str(d) for d in calendar_days()]
SIZES = {"BTC": 0.001, "ETH": 0.01}
MODES = ("base", "double", "late", "cash")


def load():
    raw = pd.read_csv(HERE / "windows.csv.gz")
    assert not raw.duplicated(["coin", "expiry", "kind", "days", "minute"]).any()
    keys = ["coin", "expiry", "days", "minute"]
    a = raw[raw.kind == "spot"].set_index(keys)
    b = raw[raw.kind == "delivery"].set_index(keys)
    assert len(a) == len(b) == 46 * 480
    bars = a.join(b, lsuffix="S", rsuffix="F", how="inner").sort_index()
    assert len(bars) == len(a)
    marks = raw[raw.kind == "mark"].copy()
    marks["hour"] = marks.minute // 60 - marks.days * 24
    return bars, marks.set_index(["coin", "expiry", "hour"]).high.sort_index()


def vwap(block, leg):
    v = block["volume" + leg].sum()
    return float(block["amount" + leg].sum() / v) if v else None


def signal(day):
    sample = day.loc[330:354]
    s, f = vwap(sample, "S"), vwap(sample, "F")
    if len(sample) != 25 or not s or not f:
        return None
    return s, f / s - 1


def side(row, leg, buy):
    q, a = getattr(row, "buyVolume" + leg), getattr(row, "buyAmount" + leg)
    if not buy:
        q, a = getattr(row, "volume" + leg) - q, getattr(row, "amount" + leg) - a
    if q < 1e-9:
        return 0, 0
    px = a / q
    assert (
        getattr(row, "low" + leg) - 0.001 <= px <= getattr(row, "high" + leg) + 0.001
    ), (row, leg, px)
    return q, px


def fill(block, entry, target, step, start, stop):
    remaining = target
    orders = []
    for row in block.loc[start : stop - 1].itertuples():
        if not remaining:
            break
        sv, s = side(row, "S", entry)
        fv, f = side(row, "F", not entry)
        n = min(remaining, math.floor(min(sv, fv) * 0.01 / step + 1e-10))
        if n < 1:
            continue
        orders.append(
            {
                "entry": entry,
                "minute": row.Index,
                "qty": n * step,
                "spot": s,
                "future": f,
                "badS": row.highS if entry else row.lowS,
                "badF": row.lowF if entry else row.highF,
                "participation": n * step / min(sv, fv),
                "forced": False,
            }
        )
        remaining -= n
    return orders, target - remaining


def calc(orders, mult=1, bad=False):
    gross = fees = 0.0
    for o in orders:
        s, f = (o["badS"], o["badF"]) if bad else (o["spot"], o["future"])
        gross += o["qty"] * (f - s) * (1 if o["entry"] else -1)
        fees += o["qty"] * (s * 0.00115 + f * 0.00065) * mult
    return gross, fees


def execute(coin, h, days, mark, mode, balance, ref):
    start = 375 if mode == "late" else 360
    step = SIZES[coin]
    target = math.floor(balance * 0.35 / ref / step)
    entry, n = fill(days[h], True, target, step, start, start + 60)
    exit_orders, k = fill(days[0], False, n, step, start, 460)
    forced = (n - k) * step
    loss = 0
    if forced:
        z = days[0].loc[460:469]
        s, f = vwap(z, "S"), vwap(z, "F")
        if s and f:
            exit_orders.append(
                {
                    "entry": False,
                    "minute": 469,
                    "qty": forced,
                    "spot": s,
                    "future": f,
                    "badS": z.lowS.min(),
                    "badF": z.highF.max(),
                    "participation": None,
                    "forced": True,
                }
            )
        else:
            loss = balance * (n - k) / target
    fills = entry + exit_orders
    mult = 2 if mode == "double" else 1
    gross, fees = calc(fills, mult)
    bad, bc = calc(fills, mult, True)
    carry = balance * (1.04 ** (h / 365) - 1) if n and mode == "cash" else 0
    pnl = gross - fees - carry - loss
    margin = None
    if n:
        i = entry[0]["minute"] // 60 - 24 * h
        j = exit_orders[-1]["minute"] // 60 if exit_orders and not loss else 7
        seq = mark.reindex(range(i, j + 1))
        paid = sum(o["spot"] * o["qty"] for o in entry)
        credits = sum(o["future"] * o["qty"] for o in entry)
        cash = balance - paid - calc(entry, mult)[1]
        assert cash > 0
        if seq.notna().all() and seq.min() > 0:
            peak = seq.max() * n * step
            margin = (cash + credits - peak) / peak
    naive = []
    for end in (False, True):
        z = days[0 if end else h].loc[start : start + 4]
        s, f = vwap(z, "S"), vwap(z, "F")
        if s and f:
            naive.append(
                {"qty": target * step, "spot": s, "future": f, "entry": not end}
            )
    ideal = None
    if len(naive) == 2:
        g, c = calc(naive, mult)
        ideal = (g - c - carry) / balance
    return {
        "balance": balance,
        "target": target * step,
        "quantity": n * step,
        "forced": forced,
        "loss": loss,
        "pnl": pnl,
        "net": pnl / balance,
        "gross": gross / balance,
        "cost": fees / balance,
        "cash": carry / balance,
        "adverse": (bad - bc - carry - loss) / balance,
        "ideal": ideal,
        "margin": margin,
        "alert": bool(n and (margin is None or margin < 0.05 or forced > 0)),
    }, fills


def infer(y, idx):
    mask = np.isfinite(y)
    n = int(mask.sum())
    out = {"t": None, "p": 1.0, "replicates": 0}
    if n < 2:
        return out
    mean = np.nanmean(y)
    u = np.where(mask, y - mean, 0)
    var = u @ u + 2 * sum((1 - i / 3) * (u[i:] @ u[:-i]) for i in (1, 2))
    if var <= 0:
        return out
    counts = mask[idx].sum(axis=1)
    sim = u[idx].sum(axis=1)[counts > 0] / counts[counts > 0]
    return {
        "t": float(mean * n / np.sqrt(var)),
        "p": float((1 + (sim >= mean).sum()) / (1 + len(sim))),
        "replicates": len(sim),
    }


def avg(x):
    return None if x.dropna().empty else float(x.mean())


def summary(log, idx):
    x = log[log["mode"] == "base"]
    y = x.set_index("expiry").net.reindex(DATES)
    pre = x.expiry < "2024"
    filled = x.quantity > 0
    stats = {
        k: avg(x[k]) for k in ["net", "gross", "cost", "adverse", "ideal", "premium"]
    }
    stats.update(infer(y.to_numpy(), idx))
    stats.update(
        n=len(x),
        trades=int(filled.sum()),
        partial=int((filled & (x.quantity < x.target)).sum()),
        miss=int((~filled).sum()),
        forced=int((x.forced > 0).sum()),
        pre=avg(x[pre].net),
        post=avg(x[~pre].net),
        early=int((pre & filled).sum()),
        recent=int((~pre & filled).sum()),
        drop2=avg(x.net.sort_values().iloc[:-2]),
        margin=float(x.margin.min()) if x.margin.notna().any() else None,
        annual={
            str(j): avg(x[x.expiry.str.startswith(str(j))].net)
            for j in range(2021, 2027)
        },
        omitYear=[
            avg(x[~x.expiry.str.startswith(str(j))].net) for j in range(2021, 2027)
        ],
        profit={mode: float(log[log["mode"] == mode].pnl.sum()) for mode in MODES},
        top2=float(x.pnl.nlargest(2).sum()),
        alert=bool(log.alert.any()),
    )
    return stats


def check(r):
    return bool(
        r["trades"] >= 12
        and min(r["early"], r["recent"]) >= 4
        and r["net"] >= 0.0005
        and (r["t"] or 0) >= 3
        and r["holm"] <= 0.05
        and min(r["pre"], r["post"], r["drop2"], *r["omitYear"], *r["profit"].values())
        > 0
        and not r["alert"]
    )


def run():
    bars, marks = load()
    logs = []
    orders = []
    signals = []
    for coin in SIZES:
        for h in (5, 10):
            balances = {(k, m): 10000.0 for k in ("all", "high", "low") for m in MODES}
            for d in DATES:
                days = {i: bars.loc[(coin, d, i)] for i in [0, h]}
                sig = signal(days[h])
                signals.append(
                    {
                        "coin": coin,
                        "expiry": d,
                        "hold": h,
                        "reference": sig[0] if sig else None,
                        "premium": sig[1] if sig else None,
                    }
                )
                if sig is None:
                    continue
                ref, prem = sig
                for k in ("all", "high" if prem > 0.0036 else "low"):
                    for mode in MODES if k != "low" else ("base",):
                        key = {"rule": f"{coin}{h}_{k}", "expiry": d, "mode": mode}
                        r, f = execute(
                            coin,
                            h,
                            days,
                            marks.loc[(coin, d)],
                            mode,
                            balances[k, mode],
                            ref,
                        )
                        logs.append({**key, "premium": prem, **r})
                        orders.extend({**key, **o} for o in f)
                        balances[k, mode] += r["pnl"]
    frame = pd.DataFrame(logs)
    rng = np.random.default_rng(304)
    idx = ((rng.integers(23, size=(19999, 8, 1)) + np.arange(3)) % 23).reshape(
        19999, -1
    )[:, :23]
    tests = {}
    for c in SIZES:
        for h in (5, 10):
            for k in ("all", "high"):
                key = f"{c}{h}_{k}"
                r = tests[key] = summary(frame[frame.rule == key], idx)
                r["low"] = avg(frame[frame.rule == f"{c}{h}_low"].net)
                r["missing"] = sum(
                    x["reference"] is None and x["coin"] == c and x["hold"] == h
                    for x in signals
                )
    adj = 0
    for i, r in enumerate(sorted(tests.values(), key=lambda r: r["p"])):
        adj = max(adj, min(1.0, (8 - i) * r["p"]))
        r["holm"] = adj
        r["watch"] = check(r) and not r["missing"]
    for name, data in [
        ("periods", frame),
        ("fills", pd.DataFrame(orders)),
        ("signals", pd.DataFrame(signals)),
    ]:
        data.to_csv(
            HERE / (name + ".csv.gz"),
            index=False,
            compression={"method": "gzip", "mtime": 0},
        )
    (HERE / "results.json").write_text(
        json.dumps(tests, indent=2, allow_nan=False) + "\n"
    )
    for k, r in tests.items():
        print(k, r["n"], r["trades"], r["net"], r["profit"], r["watch"])


if __name__ == "__main__":
    run()
