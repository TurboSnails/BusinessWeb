"""Cash-constrained replay from archived order tapes, with attribution by mandate."""

import csv
import sys
from collections import defaultdict
from datetime import date
from math import floor
from pathlib import Path

import numpy as np
import pandas as pd

HERE = Path(__file__).resolve().parent
M = HERE.parent / "short-term-cb-index-2026-12-25"
R = HERE.parent / "short-term-cb-decisions-2026-12-25"
sys.path.insert(0, str(R))
from events209 import DS, IX, read

START = "2020-04-07"
DAYS = [d for d in DS if d >= START]
CAPITAL = 1_000_000
CASES = {
    "base": ("primary", 0.0015),
    "double": ("primary", 0.003),
    "strict": ("strict", 0.0015),
    "late": ("late", 0.0015),
    "both": ("late", 0.003),
}
ETF = {
    r["date"]: float(r["open"])
    for r in csv.DictReader((HERE / "511380.csv").read_text().splitlines())
}
assert list(ETF) == DAYS


def tapes():
    a = read(M / "orders.json.gz")["M1P"]
    seen = set()
    out = []
    for row in csv.DictReader((M / "events.csv").read_text().splitlines()):
        if row["rule"] != "M1P":
            continue
        k = row["code"]
        roll = row["roll"]
        z = a[roll]
        assert k in z["matches"] and (roll, k) not in seen
        seen.add((roll, k))
        out.append(
            {
                "uid": "M" + roll + "-" + k,
                "leg": "M",
                "code": k,
                "size": float(row["size"]),
                "primary": z["trades"][k],
                "late": z["late"][k],
                "strict_later": False,
            }
        )
    assert len(seen) == sum(len(z["matches"]) for z in a.values())
    for r in read(R / "orders.json.gz"):
        if r["rule"] != "R5":
            continue
        k = r["code"]
        out.append(
            {
                "uid": "R" + r["id"],
                "leg": "R",
                "code": k,
                "size": r["size"],
                "primary": r["primary"][k],
                "late": r["late"][k],
                "strict_later": r["strict_later"],
            }
        )
    assert len(out) == len({r["uid"] for r in out})
    return out


def age(d, end):
    return (date.fromisoformat(end) - date.fromisoformat(d)).days


def replay(tape, legs, case, dates=DAYS):
    mode, fee = CASES[case]
    pending = defaultdict(list)
    for r in tape:
        if r["leg"] not in legs or r["primary"]["entry"] < dates[0]:
            continue
        delay = mode == "late" or (mode == "strict" and r["strict_later"])
        t = r["late" if delay else "primary"]
        assert dates[0] <= t["entry"] <= dates[-1]
        pending[t["entry"]].append((r, t))
    pos = {}
    cash = CAPITAL
    orders = []
    daily = []
    # Each leg owns its cumulative net flows plus the marked value of open bonds.
    flows = {"M": 0.0, "R": 0.0}
    for day in dates:
        start_cash = cash
        slots = floor(cash / 100000)
        active = {leg for leg, _, _, _ in pos.values()}
        for r, t in sorted(
            pending[day], key=lambda x: (-x[0]["size"], x[0]["code"], x[0]["leg"])
        ):
            k, leg = r["code"], r["leg"]
            rec = {
                "uid": r["uid"],
                "leg": leg,
                "code": k,
                "size": r["size"],
                "entry": day,
                "cap": t["cap"],
                "slots": slots,
                "available": start_cash,
                "status": t["status"],
            }
            orders.append(rec)
            if k in pos or slots == 0:
                rec["status"] = "holding" if k in pos else "cash"
                continue
            slots -= 1
            if "buy" not in t:
                continue
            qty = 10 * floor(10000 / (t["cap"] * (1 + fee)))
            cost = qty * t["buy"] * (1 + fee)
            sale = qty * t["sell"] * (1 - fee)
            end = t["end"]
            assert (
                0 < cost <= min(100000, cash)
                and IX[end] - IX[day] == len(t["marks"]) >= 5
            )
            cash -= cost
            flows[leg] -= cost
            active.add(leg)
            pos[k] = (leg, t, qty, sale)
            bench = cost * (ETF[end] / ETF[day] - 1) if day in ETF else None
            rec.update(
                qty=qty,
                buy=t["buy"],
                sell=t["sell"],
                cost=cost,
                end=end,
                pnl=sale - cost,
                carry=cost * 0.02 * age(day, end) / 365,
                etf=bench,
            )
        marks = {"M": 0.0, "R": 0.0}
        for k, (leg, t, n, sale) in list(pos.items()):
            if t["end"] == day:
                cash += sale
                flows[leg] += sale
                del pos[k]
            else:
                marks[leg] += n * t["marks"][IX[day] - IX[t["entry"]]]
        equity = cash + sum(marks.values())
        assert abs(equity - CAPITAL - sum(flows.values()) - sum(marks.values())) < 1e-5
        daily.append(
            dict(
                date=day,
                cash=cash,
                equity=equity,
                **{a: marks[a] + flows[a] for a in "MR"},
                **{"active_" + a: int(a in active) for a in "MR"},
            )
        )
    assert not pos and len(orders) == sum(map(len, pending.values()))
    assert abs(cash - CAPITAL - sum(r.get("pnl", 0) for r in orders)) < 1e-5
    return pd.DataFrame(orders).set_index("uid"), pd.DataFrame(daily).set_index("date")


def verify(tape):
    m = read(M / "stress_books.json.gz")
    r = read(R / "accounts.json.gz")["R5"]
    for leg, label, ref in [
        ("M", c, m[k]) for c, k in [("base", "15"), ("double", "30"), ("late", "late")]
    ] + [
        ("R", c, r[k])
        for c, k in [
            ("base", "primary"),
            ("double", "double"),
            ("strict", "strict"),
            ("late", "late"),
        ]
    ]:
        tr, acct = replay(tape, leg, label, [d[0] for d in ref["daily"]])
        x = tr.dropna(subset=["pnl"]).reset_index()
        y = pd.DataFrame(ref["orders"])
        for col in ("entry", "code", "end", "qty"):
            assert x[col].tolist() == y[col].tolist(), (leg, label, col)
        if leg == "R":
            assert x.uid.tolist() == ("R" + y.id).tolist()
        np.testing.assert_allclose(
            x[["cost", "pnl", "carry"]], y[["cost", "pnl", "carry"]], rtol=0, atol=1e-7
        )
        np.testing.assert_allclose(
            acct[["cash", "equity"]],
            [[v[1], v[3]] for v in ref["daily"]],
            rtol=0,
            atol=1e-6,
        )
        print(leg, label, len(x), round(x.pnl.sum(), 2), "verified")
