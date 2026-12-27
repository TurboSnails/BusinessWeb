"""Linear USD-M quarterly/perpetual relative carry with independent margin accounts."""

import json
from datetime import timedelta
from math import floor

import numpy as np
import pandas as pd
from data337 import HERE, funding, load, save
from inference337 import blocks, infer

# isort: split
from carry300 import holm

FEE = 0.00065
RISK = 0.35
TEN = timedelta(days=10)


def panels(c):
    d, ph, quality = funding(c)
    z = pd.DataFrame()
    for key, kind in [("Q", "delivery"), ("P", "perp")]:
        a = load(kind)
        a = a[a.coin == c].set_index("t").sort_index()
        s = a[a.index.hour == 16].groupby(lambda t: t.normalize())
        x = s[["volume", "amount"]].sum()
        z[key + "0"] = x.amount / x.volume.where((x.volume > 0) & (s.size() == 5))
        assert s.expiry.nunique().max() == 1
        if key == "Q":
            z["expiry"] = pd.to_datetime(s.expiry.first())
        else:
            assert pd.to_datetime(s.expiry.first()).equals(z.expiry)
        for h in [17, 18, 19]:
            w = a[a.index.hour == h].copy()
            w.index = w.index.normalize()
            k = key + str(h)
            z[k] = w.amount / w.volume.where(w.volume > 0)
            for f in ["volume", "low", "high"]:
                z[k + f] = w[f]
    marks = pd.concat([load("mark"), load("repaired")])
    qh = marks[marks.coin == c].set_index("t").sort_index().high
    assert qh.index.is_unique and (qh > 0).all()
    for h in [17, 18, 19]:
        z[str(h) + "vol"] = z[["Q" + str(h) + "volume", "P" + str(h) + "volume"]].min(
            axis=1, skipna=False
        )
        for k, series in [("P", ph), ("Q", qh)]:
            z[k + str(h) + "max"] = (
                series.rolling(241)
                .max()
                .reindex(z.index + TEN + timedelta(hours=h))
                .values
            )
    z["mark"] = d["mark"]
    z["f"] = d.f
    z["cash"] = d.cash.rolling(10).sum().shift(-10)
    z["negative"] = d.negative.rolling(10).sum().shift(-10)
    z["positive"] = z.cash - z.negative
    z["D"] = (z.expiry - z.index).dt.days - 9 / 24
    z["forecast"] = 10 * ((z.Q0 / z.P0 - 1) / z.D - z.f)
    return z, quality


def ready(z, side, h):
    s = 1 if side == "Q" else -1
    a = z[(z.D > 10) & z.forecast.notna()].copy()
    assert (a.index + TEN < a.expiry).all()
    a["active"] = s * a.forecast > 4 * FEE
    a["missIn"] = ~(a[str(h) + "vol"] > 0)
    a["missOut"] = ~(z[str(h) + "vol"].shift(-10).reindex(a.index) > 0)
    # Use the next simultaneous window only after a failed exit.
    a["exitHour"] = h
    for l in range(h, 20):
        failed = ~(z[str(l) + "vol"].shift(-10).reindex(a.index) > 0)
        a.loc[(a.exitHour == l) & failed, "exitHour"] = l + 1
    for k in ["Q", "P"]:
        key = k + str(h)
        a[k] = a[key]
        entering = "low" if side == k else "high"
        leaving = "high" if side == k else "low"
        a[k + "bad"] = a[key + entering]
        for label, name in [("1", ""), ("worst", leaving), ("vol1", "volume")]:
            a[k + label] = np.select(
                [a.exitHour == l for l in range(h, 20)],
                [
                    z[k + str(l) + name].reindex(a.index + TEN).values
                    for l in range(h, 20)
                ],
                default=np.nan,
            )
    a["hi"] = a[side + str(h) + "max"]
    for l in range(h + 1, 20):
        a.loc[a.exitHour == l, "hi"] = a[
            [side + str(h) + "max", side + str(l) + "max"]
        ].max(axis=1)
    a["vol"] = a[str(h) + "vol"]
    a["vol1"] = a[["Qvol1", "Pvol1"]].min(axis=1, skipna=False)
    a["spread"] = s * ((a.Q - a.P) - (a.Q1 - a.P1))
    a["fund"] = -s * a.cash
    a["cost"] = FEE * (a.Q + a.P + a.Q1 + a.P1)
    a["pnl"] = a.spread + a.fund - a.cost
    a["net"] = a.pnl * RISK / a.mark
    a["double"] = (a.pnl - a.cost) * RISK / a.mark
    a["worst"] = (
        (
            s * (a.Qbad - a.Pbad - a.Qworst + a.Pworst)
            + a.fund
            - FEE * (a.Qbad + a.Pbad + a.Qworst + a.Pworst)
        )
        * RISK
        / a.mark
    )
    assert (
        a.loc[~a.missIn & ~a.missOut, "worst"]
        <= a.loc[~a.missIn & ~a.missOut, "net"] + 1e-10
    ).all()
    return a[
        [
            "expiry",
            "D",
            "mark",
            "f",
            "Q0",
            "P0",
            "forecast",
            "active",
            "missIn",
            "missOut",
            "exitHour",
            "Q",
            "P",
            "Q1",
            "P1",
            "vol",
            "vol1",
            "hi",
            "negative",
            "positive",
            "spread",
            "fund",
            "cost",
            "pnl",
            "net",
            "double",
            "worst",
        ]
    ]


def account(z, side, mult=1):
    nav = peak = 10000.0
    free = pd.Timestamp("2000-01-01")
    rows = []
    failed = 0
    long = "P" if side == "Q" else "Q"
    for day, r in z[z.active].iterrows():
        if day <= free:
            continue
        if r.missIn:
            failed += 1
            continue
        if r.exitHour > 19:
            raise RuntimeError(("unpriced exit", day))
        free = day + TEN
        qty = floor(nav * RISK / r.mark * 1000) / 1000
        assert qty > 0 and r.hi > 0 and r.vol1 > 0

        def balance(k, r=r, nav=nav, qty=qty):
            fees = (r[k] + r[k + "1"]) * FEE * mult
            adverse = 0 if k == "Q" else (-r.negative if side == "P" else r.positive)
            return nav / 2 / qty - fees - adverse

        short_buffer = (balance(side) + r[side] - r.hi) / r.hi
        long_buffer = (balance(long) - r[long]) / r[long]
        pnl = qty * (r.spread + r.fund - mult * r.cost)
        nav += pnl
        peak = max(nav, peak)
        rows.append(
            {
                "day": day,
                "exit": free,
                "exitHour": r.exitHour,
                "qty": qty,
                "pnl": pnl,
                "nav": nav,
                "dd": nav / peak - 1,
                "short": short_buffer,
                "long": long_buffer,
                "participation": qty / min(r.vol, r.vol1),
                "delayed": r.missOut,
            }
        )
    o = pd.DataFrame(rows)
    if not rows:
        return o, {"n": 0, "profit": 0, "minus5": 0, "margin": 0, "delayed": 0}
    return o, {
        "n": len(o),
        "profit": nav - 10000,
        "minus5": o.pnl.sum() - o.pnl.nlargest(5).sum(),
        "margin": o[["short", "long"]].min().min(),
        "delayed": int(o.delayed.sum()),
        "skip": failed,
        "above": int((o.participation > 0.01).sum()),
        "maxPart": o.participation.max(),
        "drawdown": o.dd.min(),
    }


def compare(z, field="net"):
    a = z[z.active][field]
    b = z[~z.active][field]
    return {
        "n": len(a),
        "controlN": len(b),
        "mean": a.mean(),
        "control": b.mean(),
        "delta": a.mean() - b.mean(),
    }


def run(z, side, idx):
    normal = ready(z, side, 17)
    delay = ready(z, side, 18)
    x = normal[~normal.missIn & ~normal.missOut]
    y = delay[~delay.missIn & ~delay.missOut]
    assert x.notna().all().all() and y.notna().all().all()
    a = x[x.active]
    net, delta = infer(x, idx)
    pre = x.index.year < 2023
    checks = {
        "early": compare(x[pre]),
        "late": compare(x[~pre]),
        "double": compare(x, "double"),
        "delay": compare(y),
        "drop5": compare(x.drop(a.net.nlargest(5).index)),
    }
    years = {}
    for v in range(2021, 2027):
        years[str(v)] = compare(x[x.index.year == v])
        checks["omit" + str(v)] = compare(x[x.index.year != v])
    orders = {}
    accounts = {}
    for mode, b, m in [
        ("normal", normal, 1),
        ("double", normal, 2),
        ("delay", delay, 1),
    ]:
        orders[mode], accounts[mode] = account(b, side, m)
    o = accounts["normal"]
    gates = {
        "sample": len(a) >= 100
        and min(checks[k]["n"] for k in ["early", "late"]) >= 25
        and o["n"] >= 25,
        "size": min(net["mean"], delta["mean"]) >= 0.0005,
        "t": min(net["t"], delta["t"]) >= 3,
        "stability": all(r["mean"] > 0 and r["delta"] > 0 for r in checks.values()),
        "profit": all(r["profit"] > 0 for r in accounts.values()) and o["minus5"] > 0,
        "execution": all(
            r["margin"] >= 0.05 and not r["delayed"] for r in accounts.values()
        ),
    }
    gap = normal.missIn | normal.missOut
    details = {k: (a[k] * RISK / a.mark).mean() for k in ["spread", "fund", "cost"]}
    details.update(
        extreme=a.worst.mean(),
        cash=a.net.mean() - 0.04 * 10 / 365,
        win=(a.net > 0).mean(),
        months=a.index.to_period("M").nunique(),
        median=a.net.median(),
    )
    r = {
        "base": compare(x),
        "net": net,
        "delta": delta,
        "p": max(net["p"], delta["p"]),
        "gates": gates,
        "accounts": accounts,
        "year": years,
        "stress": checks,
        "details": details,
        "missing": int(gap.sum()),
        "lost": int((gap & normal.active).sum()),
        "noSignal": int(((z.D > 10) & z.forecast.isna()).sum()),
    }
    return (
        r,
        pd.concat(orders, names=["mode", "i"]),
        pd.concat({17: normal, 18: delay}, names=["hour", "day"]),
    )


def clean(d):
    if isinstance(d, dict):
        return {k: clean(v) for k, v in d.items()}
    if isinstance(d, np.generic):
        d = d.item()
    if isinstance(d, float) and not np.isfinite(d):
        return None
    return d


def main():
    results, orders, events = {}, {}, {}
    idx = blocks()
    for c in ["BTC", "ETH"]:
        z, _ = panels(c)
        for side in ["Q", "P"]:
            k = c + side
            results[k], orders[k], events[k] = run(z, side, idx)
            print(k, results[k]["base"], results[k]["accounts"]["normal"], flush=True)
    holm(results)
    save(pd.concat(orders, names=["rule"]).reset_index(), "orders")
    save(pd.concat(events, names=["rule"]).reset_index(), "events")
    (HERE / "results.json").write_text(
        json.dumps(clean(results), indent=2, allow_nan=False) + "\n"
    )


if __name__ == "__main__":
    main()
