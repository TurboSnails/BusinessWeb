"""Information timing, two calendar controls and five-day ETF execution."""

import gzip
import json
import math
import sys
from bisect import bisect_left, bisect_right
from datetime import date, timedelta
from statistics import mean

import pandas as pd

from sources222 import FUNDS, HERE, PRIOR, STOP

EXP = HERE.parent / "short-term-expiry-2026-12-25"
sys.path.insert(0, str(EXP))
# isort: split
import expiry_l169 as etf

MAIN = FUNDS[:2]
FEE = etf.FEE
LABELS = ["event", "prev_month", "next_month", "week2", "week4"]


def save(path, a):
    s = (json.dumps(a, allow_nan=False, indent=2, default=float) + "\n").encode()
    (HERE / path).write_bytes(gzip.compress(s, mtime=0) if path.endswith(".gz") else s)


def inputs():
    extra = json.loads((HERE / "inputs.json").read_text())
    raw = json.loads(gzip.decompress(etf.RAW.read_bytes()))
    for k in FUNDS:
        quotes = raw["kline"][k + "_fqt0"]
        add = extra["quotes"][k]["rows"]
        assert quotes[-1][:3] == add[0]
        quotes.extend(add[1:])
    days = [r[0] for r in raw["kline"]["510300_fqt0"] if r[0] >= "2013-04"]
    assert days == sorted(set(days)) and days[-1] == "2026-12-25"
    bars = {k: etf.prices(raw, k, days) for k in FUNDS}
    return days, bars, extra["announcements"]


def matching(days, i):
    ends = [j for j in range(len(days) - 1) if days[j][:7] != days[j + 1][:7]]
    p = min(range(len(ends)), key=lambda j: abs(i - ends[j]))
    assert 0 < p < len(ends) - 1
    off = i - ends[p]
    start = date.fromisoformat(days[i])
    weeks = [
        bisect_left(days, (start - timedelta(days=n)).isoformat()) for n in (14, 28)
    ]
    locs = [i, ends[p - 1] + off, ends[p + 1] + off, *weeks]
    assert min(locs) >= 0 and max(locs) + 6 < len(days)
    assert (
        all(abs(i - j) >= 5 for j in locs[1:])
        and len(set(locs[1:3])) == 2
        and weeks[0] != weeks[1]
    )
    return ends[p], locs


def trade(bars, i):
    first = bars[i]
    if not first.op or first.op >= first.ref * 1.095 - 1e-12:
        return {
            "start": i,
            "end": i,
            "filled": False,
            "gross": 0.0,
            "net": 0.0,
            "double": 0.0,
            "fee": 0.0,
            "gap": None,
            "day": 0.0,
            "night": 0.0,
            "later": 0.0,
            "marks": [],
        }
    shares = 1.0
    cash = 0.0
    price = first.op
    day = night = later = 0.0
    marks = []
    last = price
    for j in range(i, len(bars)):
        b = bars[j]
        if j > i:
            shares *= b.split
            cash += shares * b.cash
        opening = (b.op or b.ref) * shares + cash
        night += (opening - last) / price
        if j >= i + 5 and b.op and b.op > b.ref * 0.905 + 1e-12:
            break
        last = (b.cl or b.ref) * shares + cash
        if j == i:
            day = (last - opening) / price
        else:
            later += (last - opening) / price
        marks.append(last)
    else:
        raise ValueError("unresolved")
    ratio = opening / price
    net = ratio * (1 - FEE) / (1 + FEE) - 1
    assert abs(day + night + later - (ratio - 1)) < 1e-12
    return {
        "start": i,
        "end": j,
        "filled": True,
        "gross": ratio - 1,
        "net": net,
        "double": ratio * (1 - 2 * FEE) / (1 + 2 * FEE) - 1,
        "fee": net - (ratio - 1),
        "gap": price / first.ref - 1,
        "day": day,
        "night": night,
        "later": later,
        "marks": marks,
        "buy": price,
        "sell": b.op,
        "receipts": opening,
        "dividend": cash,
        "shares": shares,
    }


def portfolio(days, bars, trades):
    last = days.index(STOP)
    nav = [1e6] * (last + 1)
    cash = 1e6
    busy = -1
    entries = []
    carry = 0.0
    held = 0
    for t in trades:
        i, end = t["start"], t["end"]
        cap = math.floor(bars[i].ref * 1050 + 1e-7) / 1000
        qty = 100 * math.floor(cash / (100 * cap * (1 + FEE)))
        if i <= busy or not t["filled"] or t["buy"] > cap or qty == 0:
            entries.append({"entry": days[i], "cap": cap, "qty": 0})
            continue
        assert end <= last and all(bars[l].split == 1 for l in range(i + 1, end + 1))
        cost = qty * t["buy"] * (1 + FEE)
        proceeds = qty * t["receipts"] * (1 - FEE)
        cash -= cost
        assert cash >= -1e-7
        for l, mark in enumerate(t["marks"], i):
            nav[l] = cash + qty * mark
        cash += proceeds
        nav[end:] = [cash] * (last - end + 1)
        busy = end
        held += end - i
        carry += (
            cost
            * 0.02
            * (date.fromisoformat(days[end]) - date.fromisoformat(days[i])).days
            / 365
        )
        entries.append(
            {
                "entry": days[i],
                "exit": days[end],
                "cap": cap,
                "qty": qty,
                "cost": cost,
                "proceeds": proceeds,
                "pnl": proceeds - cost,
            }
        )
    assert abs(sum(r.get("pnl", 0.0) for r in entries) + 1e6 - cash) < 1e-5
    high = nav[0]
    dd = 0.0
    for n in nav:
        high = max(high, n)
        dd = min(dd, n / high - 1)
    years = (date.fromisoformat(STOP) - date.fromisoformat(days[0])).days / 365.25
    return {
        "summary": {
            "n": sum(bool(t["qty"]) for t in entries),
            "nav": cash,
            "cagr": (cash / 1e6) ** (1 / years) - 1,
            "maxdd": dd,
            "after": cash - 1e6 - carry,
            "held": held,
            "open": 0,
        },
        "orders": entries,
        "nav": nav,
    }


def main():
    days, bars, ann = inputs()
    old = pd.read_csv(PRIOR / "fund.csv", dtype={"code": str})
    old = old[old.rule.str.endswith("I")].set_index(["code", "entry"])
    records = []
    legs = []
    orders = {k: [] for k in MAIN}
    cross = []
    for doc in ann:
        a = doc["announced"]
        i = bisect_right(days, a)
        common = [trade(bars[k], i) for k in FUNDS[2:]]
        for k in MAIN:
            event = trade(bars[k], i)
            base = {
                "code": k,
                "notice": doc["id"],
                "announced": a,
                "entry": days[i],
                "exit": days[event["end"]],
                "other": mean(t["gross"] for t in common),
                **{
                    n: v for n, v in event.items() if n not in ["marks", "start", "end"]
                },
            }
            if a == STOP:
                cross.append(base)
                continue
            assert days[i + 6] <= STOP
            for c, t in zip(FUNDS[2:], common, strict=True):
                if k == MAIN[0]:
                    legs.append(
                        {
                            "code": c,
                            "announced": a,
                            "label": "sync",
                            "shift": 0,
                            "entry": days[i],
                            "exit": days[t["end"]],
                            **{n: v for n, v in t.items() if n != "marks"},
                        }
                    )
            anchor, locs = matching(days, i)
            assert max(locs) + 6 <= days.index(STOP)
            orders[k].append(event)
            base.update(anchor=days[anchor], offset=i - anchor)
            if (k, days[i]) in old.index:
                r = old.loc[(k, days[i])]
                assert (
                    abs(event["net"] - r.fund) < 1e-12
                    and days[event["end"]] == r["exit"]
                )
                base["period"] = "seen"
            else:
                base["period"] = "earlier" if a < "2023-11" else "later"
            for shift in (0, 1):
                label = "late_" if shift else ""
                z = []
                for name, j in zip(LABELS, locs, strict=True):
                    t = trade(bars[k], j + shift)
                    z.append(t)
                    legs.append(
                        {
                            "code": k,
                            "announced": a,
                            "label": name,
                            "shift": shift,
                            "entry": days[j + shift],
                            "exit": days[t["end"]],
                            **{n: v for n, v in t.items() if n != "marks"},
                        }
                    )
                assert all(
                    t["end"] <= i + shift or t["start"] >= z[0]["end"] for t in z[1:]
                )
                if shift:
                    base["late"] = z[0]["net"]
                for ref, pair in [("A", z[1:3]), ("B", z[3:5])]:
                    base[label + ref] = mean(t["gross"] for t in pair)
                    if not shift:
                        base[ref + "_net"] = mean(t["net"] for t in pair)
            records.append(base)
    f = pd.DataFrame(records)
    assert len(f) == 54 and len(cross) == 2 and f.period.eq("seen").sum() == 33
    f.to_csv(HERE / "windows.csv", index=False)
    pd.DataFrame(legs).to_csv(
        HERE / "legs.csv.gz", index=False, compression={"method": "gzip", "mtime": 0}
    )
    save("extra.json", cross)
    accounts = {k: portfolio(days, bars[k], orders[k]) for k in MAIN}
    save("accounts.json.gz", {"days": days[: days.index(STOP) + 1], "funds": accounts})
    print(f.groupby(["code", "period"]).net.agg(["mean", "size"]))
    print([x["summary"] for x in accounts.values()])


if __name__ == "__main__":
    main()
