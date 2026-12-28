"""Monthly expiration calendar. All funds have a complete tape, checked before use."""

import gzip
import hashlib
import json
import sys
from datetime import timedelta

import numpy as np
import pandas as pd

from capture347 import CAL, HERE, SYMS

sys.path.insert(0, str(CAL.parents[1]))
from study180 import infer

FEE = 0.0005
CASH = 100000.0


def load():
    days = pd.DatetimeIndex(
        json.loads(gzip.decompress(CAL.read_bytes()))["days"]["XNYS"]
    )
    assert days.is_unique and days.is_monotonic_increasing
    return days, json.loads(gzip.decompress((HERE / "funds.json.gz").read_bytes()))


def schedule(days):
    def prev(fri):
        t = days.searchsorted(fri, side="right") - 1
        assert 0 <= t < len(days) - 1 and 0 <= (fri - days[t]).days <= 1
        return t

    for month in pd.date_range("2002-01-01", "2026-10-01", freq="MS"):
        first = month + timedelta(days=(4 - month.weekday()) % 7)
        a, b, c, d = [prev(first + timedelta(weeks=w)) for w in range(4)]
        assert a < b < c < d < len(days) - 1
        yield month.strftime("%Y-%m"), a, b, c, d, days[c].weekday() != 4


def tape(days, s, source):
    q = pd.DataFrame(
        source["rows"], index=days, columns=["op", "cl", "hi", "lo", "volume", "adj"]
    )
    for col in ["op", "cl"]:
        assert ((q.volume > 0) & (q.lo > 0) & q[col].between(q.lo, q.hi)).all(), (
            "Snapshot changed. Halt for execution review."
        )
    q["div"] = (
        pd.Series(source["div"])
        .rename(index=pd.Timestamp)
        .reindex(days, fill_value=0.0)
    )
    assert source["splits"] == ({"2005-06-09": 2.0} if s == "IWM" else {})
    q["unit"] = np.where((s == "IWM") & (days < "2005-06-09"), 2.0, 1.0)
    return q


def evaluate(q):
    op, cl, div, unit = [q[col].to_numpy() for col in ("op", "cl", "div", "unit")]
    days = q.index
    cum = np.cumsum(div)

    def ret(i, j, fee=0.0, late=False):
        px = op if late else cl
        i += int(late)
        j += int(late)
        return (px[j] * (1 - fee) + (cum[j] - cum[i])) / (px[i] * (1 + fee)) - 1

    iso = lambda t: str(days[t].date())
    rows = []
    for month, a, b, c, d, holiday in schedule(days):
        n = c - b
        gross = ret(b, c)
        net = ret(b, c, FEE)
        prior = ret(a, b)
        later = ret(c, d)
        ref = (prior + later) / 2
        delayed = ret(b, c, FEE, True)
        equal = (ret(b - n, b) + ret(c, c + n)) / 2
        cash = cum[c] - cum[b]
        rows.append(
            {
                "month": month,
                "start": iso(a),
                "entry": iso(b),
                "exit": iso(c),
                "end": iso(d),
                "holiday": holiday,
                "days": n,
                "full": n == b - a == d - c == 5,
                "quarter": days[c].month % 3 == 0,
                "prior": prior,
                "later": later,
                "ref": ref,
                "gross": gross,
                "net": net,
                "diff": net - ref,
                "dividend": cash,
                "priceOnly": (cl[c] * (1 - FEE)) / (cl[b] * (1 + FEE)) - 1,
                "prevGap": (op[b + 1] + div[b + 1]) / cl[b] - 1,
                "week": (cl[c] + cum[c] - cum[b + 1]) / op[b + 1] - 1,
                "same": net - (ret(a, b, FEE) + ret(c, d, FEE)) / 2,
                "matched": net - equal,
                "double": ret(b, c, 2 * FEE) - ref,
                "late": delayed - (ret(a, b, late=True) + ret(c, d, late=True)) / 2,
                "lateNet": delayed,
            }
        )
    z = pd.DataFrame(rows)
    # Independent wallets. nav holds fractional shares. broker uses actual whole shares.
    nav = 1.0
    free = CASH
    receivables = []
    curve = []
    deals = []

    def settle(t):
        nonlocal free, receivables
        free += sum(v for date, v in receivables if date <= days[t])
        receivables = [(date, v) for date, v in receivables if date > days[t]]

    for r in z.itertuples():
        i = days.get_loc(r.entry)
        j = days.get_loc(r.exit)
        settle(i)
        limit = 1.05 * cl[i - 1] * unit[i]
        order = int(free / (limit * (1 + FEE)))
        actual = cl[i] * unit[i]
        qty = order if actual <= limit else 0
        shares = qty * unit[i]
        cost = shares * cl[i] * (1 + FEE)
        free -= cost
        assert free >= 0
        fraction = nav / (cl[i] * (1 + FEE))
        for t in range(i, j + 1):
            if t > i:
                settle(t)
                if div[t] > 0 and shares:
                    receivables.append((days[t] + timedelta(days=60), shares * div[t]))
            px = cl[t] * (1 - FEE if t == j else 1)
            eq = fraction * (px + cum[t] - cum[i])
            wealth = free + shares * px + sum(v for _, v in receivables)
            curve.append((iso(t), eq, wealth, free, sum(v for _, v in receivables)))
        free += shares * px
        nav *= 1 + r.net
        assert abs(eq - nav) < 1e-9
        deals.append(
            {
                "limit": limit,
                "order": order,
                "qty": qty,
                "cost": cost,
                "sold": int(shares / unit[j]),
                "proceeds": shares * px,
                "coupon": shares * r.dividend,
                "wealth": wealth,
                "freeAfter": free,
                "nav": nav,
            }
        )
    history = pd.DataFrame(
        curve, columns=["day", "nav", "wealth", "uninvested", "receivable"]
    )
    return pd.concat([z, pd.DataFrame(deals)], axis=1), history


def drawdown(v):
    return float((v / np.maximum.accumulate(v) - 1).min())


def summarize(z, h):
    x = z["diff"]
    vals = infer(x.to_numpy())
    part = {}
    for name, sub in {
        "all": z,
        "early": z[z.month < "2014"],
        "post": z[z.month >= "2014"],
        "modern": z[z.month >= "2020"],
        "regular": z[~z.quarter],
        "quarter": z[z.quarter],
        "full": z[z.full],
        "trim": z.drop(x.nlargest(10).index),
        "ex": z[z.dividend > 0],
        "plain": z[z.dividend == 0],
    }.items():
        part[name] = dict(
            n=len(sub),
            **{
                f: float(sub[f].mean()) if len(sub) else None
                for f in [
                    "net",
                    "gross",
                    "ref",
                    "diff",
                    "prior",
                    "later",
                    "same",
                    "double",
                    "late",
                    "matched",
                    "prevGap",
                    "week",
                    "priceOnly",
                ]
            },
        )
    checks = [
        part[k]["diff"] for k in ["early", "post", "modern", "regular", "full", "trim"]
    ] + [part["all"][k] for k in ["matched", "double", "late"]]
    book = {
        "start": CASH,
        "trades": int((z.qty > 0).sum()),
        "end": z.wealth.iloc[-1],
        "free": z.freeAfter.iloc[-1],
        "dd": drawdown(np.r_[CASH, h.wealth]),
        "minCash": h.uninvested.min(),
        "fraction": z.nav.iloc[-1],
        "maxDD": drawdown(np.r_[1.0, h.nav]),
        "annual": z.nav.iloc[-1] ** (12 / len(z)) - 1,
    }
    screen = (
        len(z) >= 120
        and book["trades"] >= 0.95 * len(z)
        and z.net.mean() > 0
        and x.mean() >= 0.001
        and vals["t"] >= 3
        and all(v is not None and v > 0 for v in checks)
        and book["end"] > CASH
        and book["fraction"] > 1
        and book["minCash"] >= 0
    )
    return dict(
        **vals,
        parts=part,
        account=book,
        screen=bool(screen),
        win=float((z.net > 0).mean()),
        worst=z.net.min(),
        best=z.net.max(),
        holiday=int(z.holiday.sum()),
        length=z.days.value_counts().to_dict(),
        annual={yr: float(d["diff"].mean()) for yr, d in z.groupby(z.month.str[:4])},
    )


def adjust(tests):
    p = 0.0
    for i, k in enumerate(sorted(tests, key=lambda k: tests[k]["p"])):
        r = tests[k]
        p = max(p, min(1.0, (len(tests) - i) * r["p"]))
        r.update(holm=p, watch=bool(r["screen"] and p <= 0.05))


def main():
    days, raw = load()
    tests = {}
    trades = {}
    curves = {}
    for s in SYMS:
        q = tape(days, s, raw[s])
        z, h = evaluate(q)
        trades[s] = z
        curves[s] = h
        tests[s] = summarize(z, h)
    adjust(tests)
    paired = trades["OEF"]["diff"] - trades["IWM"]["diff"]
    out = {
        "tests": tests,
        "paired": dict(
            all=paired.mean(),
            post=paired[trades["OEF"].month >= "2014"].mean(),
            early=paired[trades["OEF"].month < "2014"].mean(),
            **infer(paired.to_numpy()),
        ),
    }
    out["hash"] = hashlib.sha256(
        b"".join(
            p.read_bytes()
            for p in [
                HERE / "PLAN.md",
                HERE / "study347.py",
                HERE / "capture347.py",
                HERE / "funds.json.gz",
                CAL,
                CAL.parents[1] / "study180.py",
            ]
        )
    ).hexdigest()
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
        json.dumps(out, indent=2, default=float, allow_nan=False) + "\n"
    )
    for k, r in tests.items():
        print(
            k,
            r["parts"]["all"]["net"],
            r["parts"]["all"]["diff"],
            r["t"],
            r["holm"],
            r["watch"],
        )


if __name__ == "__main__":
    main()
