"""Pre-holiday close to close. Reference dates do not enter the order path."""

import gzip
import hashlib
import json
import sys
from datetime import timedelta
from pathlib import Path

import numpy as np
import pandas as pd

HERE = Path(__file__).resolve().parent
SOURCE = HERE.parent / "short-term-option-week-2026-12-28"
sys.path.insert(0, str(SOURCE))
import study347 as lib

SYMS = ["SPY", "QQQ", "IWM", "OEF"]
FEE = 0.0005
CASH = 100000.0


def panels(q):
    prev = q.cl.shift()

    def r(fee, entry=prev, dist=q["div"]):
        return ((1 - fee) * q.cl + dist) / ((1 + fee) * entry) - 1

    return pd.DataFrame(
        {
            "gross": r(0),
            "net": r(FEE),
            "double": r(2 * FEE),
            "price": r(FEE, dist=0),
            "gap": (q.op + q["div"]) / prev - 1,
            "day": r(0, q.op, 0),
            "dayNet": r(FEE, q.op, 0),
            "back": (q.op.shift(-1) + q["div"].shift(-1)) / q.cl - 1,
            "volumeRatio": q.volume / q.volume.shift().rolling(20).median(),
        }
    )


def book(q, dates):
    money = CASH
    pending = []
    nav = 1.0
    orders = []
    marks = []

    def receive(t):
        nonlocal pending, money
        money += sum(x for when, x in pending if when <= t)
        pending = [(when, x) for when, x in pending if when > t]

    def mark(t, equity, frac):
        due = sum(x for _, x in pending)
        marks.append(
            {
                "date": str(t.date()),
                "nav": frac,
                "free": money,
                "due": due,
                "sharesValue": equity,
                "wealth": money + due + equity,
            }
        )
        assert money >= -1e-8

    for day in dates:
        i = q.index.get_loc(day)
        a, b = q.iloc[i - 1], q.iloc[i]
        receive(a.name)
        cap = q.cl.iloc[i - 2] * 1.05 * a.unit
        size = int(money / (cap * (1 + FEE)))
        qty = size if a.cl * a.unit <= cap else 0
        shares = qty * a.unit
        cost = shares * a.cl * (1 + FEE)
        money -= cost
        mark(a.name, shares * a.cl, nav / (1 + FEE))
        receive(b.name)
        proceeds = shares * b.cl * (1 - FEE)
        coupon = shares * b["div"]
        pending.append((q.index[i + 2], proceeds))
        if coupon:
            pending.append((day + timedelta(days=60), coupon))
        nav *= (b.cl * (1 - FEE) + b["div"]) / (a.cl * (1 + FEE))
        mark(day, 0, nav)
        orders.append(
            {
                "limit": cap,
                "order": size,
                "qty": qty,
                "sold": shares / b.unit,
                "cost": cost,
                "proceeds": proceeds,
                "coupon": coupon,
                "wealth": marks[-1]["wealth"],
                "nav": nav,
            }
        )
    receive(q.index[-1])
    assert not pending and abs(money - orders[-1]["wealth"]) < 1e-6
    return pd.DataFrame(orders), pd.DataFrame(marks)


def evaluate(q, cal):
    p = panels(q)

    def at(key):
        return p.loc[pd.to_datetime(cal[key])].reset_index(drop=True)

    a, x, b = map(at, ["prior", "exit", "later"])
    peer = (a + b) / 2
    assert all(np.isfinite(v).all().all() for v in (a, x, b))
    t = pd.to_datetime(cal.exit)
    orders, curve = book(q, t)
    z = pd.concat([cal, x, orders], axis=1)
    z["tradedRatio"] = (q.cl / q.cl.shift()).loc[t].to_numpy()
    z["priorGross"] = a.gross
    z["laterGross"] = b.gross
    z["ref"] = peer.gross
    z["diff"] = x.net - peer.gross
    z["same"] = x.net - peer.net
    z["oneSide"] = x.net - a.gross
    z["stress"] = x.double - peer.gross
    z["late"] = x.dayNet - peer.day
    z["volumeDiff"] = x.volumeRatio - peer.volumeRatio
    z["gapDiff"] = x.gap - peer.gap
    z["dayDiff"] = x.day - peer.day
    z["backDiff"] = x.back - peer.back
    z["ex"] = q["div"].loc[t].to_numpy()
    z["normalMonth"] = [
        q.index[i - 1].month == q.index[i + 3].month for i in q.index.get_indexer(t)
    ]
    return z, curve


def summarize(z, h):
    cols = [
        "gross",
        "tradedRatio",
        "net",
        "diff",
        "ref",
        "same",
        "oneSide",
        "stress",
        "late",
        "price",
        "gap",
        "day",
        "dayNet",
        "back",
        "volumeRatio",
        "volumeDiff",
        "gapDiff",
        "dayDiff",
        "backDiff",
    ]

    def stats(g):
        return {"n": len(g), **{k: float(g[k].mean()) for k in cols}}

    parts = {
        k: stats(g)
        for k, g in {
            "all": z,
            "before": z[z.exit < "2014"],
            "post": z[z.exit >= "2014"],
            "modern": z[z.exit >= "2020"],
            "full": z[~z.early],
            "short": z[z.early],
            "plain": z[z.normalMonth],
            "trim": z.drop(z["diff"].nlargest(10).index),
        }.items()
    }
    dates = {k: stats(g) for k, g in z.groupby("name")}
    yearly = {k: stats(g) for k, g in z.groupby(z.exit.str[:4])}
    leave = {k: float(z.loc[z.name != k, "diff"].mean()) for k in dates}
    acc = {
        "trades": int(z.qty.gt(0).sum()),
        "end": z.wealth.iloc[-1],
        "fraction": z.nav.iloc[-1],
        "dd": lib.drawdown(np.r_[CASH, h.wealth]),
        "fracDD": lib.drawdown(np.r_[1, h.nav]),
        "minCash": h.free.min(),
        "distributions": z.coupon.sum(),
    }
    basic = parts["all"]
    checks = [
        parts[k]["diff"] for k in ("before", "post", "modern", "full", "plain", "trim")
    ] + [basic["stress"], basic["late"], *leave.values()]
    score = lib.infer(z["diff"].to_numpy())
    ok = (
        len(z) >= 150
        and acc["trades"] >= len(z) * 0.95
        and basic["net"] > 0
        and basic["diff"] >= 0.001
        and score["t"] >= 3
        and all(x > 0 for x in checks)
        and acc["end"] > CASH
        and acc["fraction"] > 1
        and acc["minCash"] >= 0
    )
    return {
        **score,
        "parts": parts,
        "account": acc,
        "holidays": dates,
        "years": yearly,
        "without": leave,
        "screen": bool(ok),
        "win": z.net.gt(0).mean(),
        "exCount": int(z.ex.gt(0).sum()),
        "worst": z.net.min(),
        "best": z.net.max(),
    }


def main():
    days, raw = lib.load()
    cal = pd.read_csv(HERE / "calendar.csv")
    tests = {}
    trades = {}
    curves = {}
    for s in SYMS:
        q = lib.tape(days, s, raw[s])
        trades[s], curves[s] = evaluate(q, cal)
        tests[s] = summarize(trades[s], curves[s])
    lib.adjust(tests)
    files = (
        [HERE / k for k in ("PLAN.md", "calendar.csv", "holidays349.py", "study349.py")]
        + [SOURCE / k for k in ("study347.py", "capture347.py", "funds.json.gz")]
        + [lib.CAL, lib.CAL.parents[1] / "study180.py"]
    )
    digest = hashlib.sha256(b"".join(p.read_bytes() for p in files)).hexdigest()
    for name, rows in [("trades", trades), ("curves", curves)]:
        (HERE / (name + ".csv.gz")).write_bytes(
            gzip.compress(
                pd.concat(rows, names=["fund", "row"])
                .reset_index()
                .to_csv(index=False)
                .encode(),
                mtime=0,
            )
        )
    (HERE / "results.json").write_text(
        json.dumps(
            {"hash": digest, "tests": tests}, indent=2, allow_nan=False, default=float
        )
        + "\n"
    )
    for k, v in tests.items():
        print(
            k,
            [
                round(v["parts"]["all"][m] * 1e4, 3)
                for m in ["gross", "net", "ref", "diff", "late", "same"]
            ],
            v["t"],
            v["holm"],
            v["watch"],
            v["account"]["end"],
        )


if __name__ == "__main__":
    main()
