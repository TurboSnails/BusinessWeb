"""Equal coin spot and short linear perpetual funding tests."""

import json
from datetime import timedelta

import numpy as np
import pandas as pd

from data300 import COINS, DAYS, HERE, raw, read
from inference300 import blocks, infer

RISK = 0.35
SPOT = 0.00115
PERP = 0.00065


def signal(f, h):
    return np.rint(f * 1e8) * h > 360000


def windows(d, high, h, hour=17):
    z = d[["mark", "f"]].copy()
    z["active"] = signal(z.f, h)
    z["S"] = d["spot" + str(hour)]
    z["P"] = d["perp" + str(hour)]
    z["S1"] = z.S.shift(-h)
    z["P1"] = z.P.shift(-h)
    z["inFee"] = z.S * SPOT + z.P * PERP
    z["outFee"] = z.inFee.shift(-h)
    z["vol"] = d[["spotVol" + str(hour), "perpVol" + str(hour)]].min(
        axis=1, skipna=False
    )
    z["vol1"] = z.vol.shift(-h)
    z["high"] = (
        high.rolling(24 * h + 1)
        .max()
        .shift(-24 * h)
        .reindex(d.index + timedelta(hours=hour))
        .values
    )
    for k in ["cash", "negative", "other"]:
        z[k] = d[k].rolling(h).sum().shift(-h)
    z["missIn"] = z.S.isna() | z.P.isna()
    z["missOut"] = z.S1.isna() | z.P1.isna()
    if hour == 17:
        miss = z.missOut
        for k in ["S", "P"]:
            field = {"S": "spot", "P": "perp"}.get(k)
            if field:
                z.loc[miss, k + "1"] = d[field + "18"].shift(-h)[miss]
        z.loc[miss, "vol1"] = (
            d[["spotVol18", "perpVol18"]].min(axis=1, skipna=False).shift(-h)[miss]
        )
        z.loc[miss, "outFee"] = z.S1[miss] * SPOT + z.P1[miss] * PERP
        later = (
            high.rolling(24 * h + 2)
            .max()
            .shift(-24 * h - 1)
            .reindex(d.index + timedelta(hours=17))
            .values
        )
        z.loc[miss, "high"] = later[miss]
    z["basis"] = z.P - z.S - (z.P1 - z.S1)
    z["fees"] = z.inFee + z.outFee
    z["unit"] = z.cash + z.basis - z.fees
    z["net"] = z.unit * RISK / z.mark
    z["double"] = (z.unit - z.fees) * RISK / z.mark
    return z.iloc[:-h].copy()


def account(z, h, fee=1):
    nav = 10000.0
    last = DAYS[0] - timedelta(days=1)
    orders = []
    missed = 0
    for r in z[z.active].itertuples():
        if r.Index <= last:
            continue
        if r.missIn:
            missed += 1
            continue
        assert min(r.S, r.P, r.S1, r.P1, r.vol, r.vol1) > 0 and np.isfinite(r.net)
        q = np.floor(nav * RISK / r.mark * 1000) / 1000
        assert q > 0
        cash = nav - q * (r.S + fee * r.inFee)
        buffer = (cash + q * (r.P - r.high + r.negative)) / (q * r.high)
        last = r.Index + timedelta(days=h)
        pnl = q * (r.basis + r.cash - fee * r.fees)
        orders.append(
            {
                "date": str(r.Index.date()),
                "exit": str(last.date()),
                "delayed": r.missOut,
                "quantity": q,
                "initial": nav,
                "pnl": pnl,
                "funding": q * r.cash,
                "basis": q * r.basis,
                "fees": fee * q * r.fees,
                "reserve": buffer,
                "volumeShare": q / min(r.vol, r.vol1),
                "nav": nav + pnl,
            }
        )
        nav += pnl
    book = pd.DataFrame(orders)
    curve = np.r_[10000.0, book.nav.values]
    years = (DAYS[-1] - DAYS[0]).days / 365.25
    return book, {
        "n": len(book),
        "missed": missed,
        "delayed": int(book.delayed.sum()),
        "profit": nav - 10000,
        "cagr": (nav / 10000) ** (1 / years) - 1,
        "win": book.pnl.gt(0).mean(),
        "drawdown": (curve / np.maximum.accumulate(curve) - 1).min(),
        "minus5": nav - 10000 - book.pnl.nlargest(5).sum(),
        "worst": book.pnl.min(),
        "margin": book.reserve.min(),
        "maxVolume": book.volumeShare.max(),
        "cashGap": nav - 10000 * (1.04**years),
        "funding": book.funding.sum(),
        "basis": book.basis.sum(),
        "fees": book.fees.sum(),
    }


def compare(z, field="net"):
    a = z[z.active]
    b = z[~z.active]
    x = a[field].mean()
    y = b[field].mean()
    return {"n": len(a), "controlN": len(b), "mean": x, "control": y, "delta": x - y}


def test(d, high, h, idx):
    z = windows(d, high, h)
    later = windows(d, high, h, 18)
    failed = z[z.missIn | z.missOut]
    x = z.drop(failed.index)
    assert x.notna().all().all() and later.notna().all().all()
    active = x[x.active]
    best = active.net.nlargest(5)
    pre = x.index.year < 2023
    net, delta = infer(x, idx)
    checks = {
        "early": compare(x[pre]),
        "late": compare(x[~pre]),
        "drop5": compare(x.drop(best.index)),
        "double": compare(x, "double"),
        "delay": compare(later),
    }
    annual = {}
    for y in x.index.year.unique():
        checks["omit" + str(y)] = compare(x[x.index.year != y])
        sub = x[x.index.year == y]
        annual[str(y)] = (
            compare(sub) if sub.active.any() else {"n": 0, "controlN": len(sub)}
        )
    accounts = {}
    orders = {}
    for k, b, f in [("normal", z, 1), ("double", z, 2), ("delay", later, 1)]:
        orders[k], accounts[k] = account(b, h, f)
    normal = accounts["normal"]
    gates = {
        "sample": len(active) >= 100
        and min(checks[k]["n"] for k in ["early", "late"]) >= 25
        and normal["n"] >= 25,
        "size": min(net["mean"], delta["mean"]) >= 0.0005,
        "t": min(net["t"], delta["t"]) >= 3,
        "stability": all(min(r["mean"], r["delta"]) > 0 for r in checks.values()),
        "profit": all(a["profit"] > 0 for a in accounts.values())
        and normal["minus5"] > 0,
        "execution": normal["delayed"] == 0
        and all(a["margin"] >= 0.05 for a in accounts.values()),
    }
    breakdown = {
        k: (active[k] * RISK / active.mark).mean()
        for k in ["cash", "basis", "fees", "other"]
    }
    breakdown.update(
        {
            "median": active.net.median(),
            "win": active.net.gt(0).mean(),
            "worst": active.net.min(),
            "projected": active.f.mean() * h * RISK,
            "worstDay": str(active.net.idxmin().date()),
            "activeMonths": len(active.index.to_period("M").unique()),
        }
    )
    result = {
        "gaps": {
            str(r.Index.date()): [r.active, r.missIn, r.missOut]
            for r in failed.itertuples()
        },
        "base": compare(x),
        "net": net,
        "delta": delta,
        "p": max(net["p"], delta["p"]),
        "details": breakdown,
        "stress": checks,
        "year": annual,
        "accounts": accounts,
        "gates": gates,
    }
    return (
        result,
        pd.concat(orders, names=["mode", "order"]),
        pd.concat({"17": z, "18": later}, names=["hour", "day"]),
    )


def holm(r):
    running = 0
    for n, key in enumerate(sorted(r, key=lambda k: r[k]["p"])):
        row = r[key]
        running = min(1, max(running, (len(r) - n) * row["p"]))
        row["holm"] = running
        row["watch"] = running <= 0.05 and all(row["gates"].values())


def run():
    idx = blocks()
    data = raw()
    stats, results, orders, events = {}, {}, {}, {}
    for c in COINS:
        d, high, stats[c] = read(c, data)
        for h in (5, 10):
            k = c + str(h)
            results[k], orders[k], events[k] = test(d, high, h, idx)
    holm(results)
    for k, v in results.items():
        print(k, v["base"], v["holm"], v["watch"])
    for file, frames in [("orders", orders), ("events", events)]:
        pd.concat(frames, names=["rule"]).to_csv(
            HERE / (file + ".csv.gz"), compression={"method": "gzip", "mtime": 0}
        )
    (HERE / "results.json").write_text(
        json.dumps(
            {"checks": stats, "tests": results},
            allow_nan=False,
            indent=2,
            default=lambda x: x.item(),
        )
        + "\n"
    )


if __name__ == "__main__":
    run()
