"""L-169 frozen ETF event study. Offline, no parameter search."""
import csv
import gzip
import hashlib
import json
import math
from bisect import bisect_left, bisect_right
from collections import Counter
from dataclasses import dataclass
from datetime import date, timedelta
from pathlib import Path
from statistics import fmean

HERE = Path(__file__).resolve().parent
RAW = HERE.parent / "etf-adjust-audit-2026-11-30" / "inputs-raw.json.gz"
CAL = HERE / "cffex.csv"
FUNDS = {"510300": "IF", "510500": "IC"}
FEE = 0.0008


def expiry_dates(days):
    with CAL.open() as f:
        official = {r["yymm"]: r["expiry"] for r in csv.DictReader(f)}
    events = {}
    for month in sorted({d[:7] for d in days}):
        day = date.fromisoformat(month + "-15")
        friday = day + timedelta(days=(4 - day.weekday()) % 7)
        i = bisect_left(days, friday.isoformat())
        if i >= len(days) or days[i] != official[friday.strftime("%y%m")]:
            raise ValueError(f"Calendar mismatch in {month}")
        events[month] = (friday.isoformat(), i)
    assert len(events) == len(official) == 139
    return events


@dataclass
class Bar:
    op: float
    cl: float
    ref: float
    split: float = 1.
    cash: float = 0.


def prices(raw, code, days):
    quotes = {d: (op, cl) for d, op, cl, *_ in raw["kline"][code + "_fqt0"]}
    bars = [Bar(*quotes.get(d, (None, None)), 0) for d in days]
    actions = raw["fhsp"][code]
    for s in actions["splits"]:
        i = bisect_right(days, s["date"])
        if 0 < i < len(days):
            before, after = map(float, s["ratio"].split(":"))
            bars[i].split *= after / before
    for div in actions["dividends"]:
        if days[0] <= div["ex"] <= days[-1]:
            bars[days.index(div["ex"])].cash += div["per10"] / 10
    prev = quotes[max(d for d in quotes if d < days[0])][1]
    for b in bars:
        b.ref = prev / b.split - b.cash
        prev = b.cl or b.ref
    return bars


def order(bars, start, end, slot, fee, occupied=-1):
    """Values are relative to capital before the buy. Only close marks enter drawdown."""
    if start < 0 or end >= len(bars):
        return None
    entry = getattr(bars[start], slot)
    row = dict(start=start, planned_end=end, end=end, exit_slot=slot, net=0., marks=[])
    if start <= occupied:
        return dict(row, status="overlap")
    if not entry or entry >= bars[start].ref * 1.095 - 1e-12:
        return dict(row, status="no_buy")
    shares, cash = 1., 0.
    cost = entry * (1 + fee)
    row["marks"].append((bars[start].cl or entry) / cost)
    for i in range(start + 1, len(bars)):
        b = bars[i]
        shares *= b.split
        cash += shares * b.cash
        exit_slot = slot if i == end else "cl"
        sale = getattr(b, exit_slot)
        if i >= end and sale and sale > b.ref * .905 + 1e-12:
            gross = (sale * shares + cash) / entry
            factor = gross * (1 - fee) / (1 + fee)
            row["marks"].append(factor)
            return dict(row, end=i, exit_slot=exit_slot, status="filled", buy=entry,
                        sell=sale, units=shares, dividend=cash, gross=gross-1, net=factor-1)
        row["marks"].append(((b.cl or b.ref) * shares + cash) / cost)
    return None


def weekday(d):
    return date.fromisoformat(d).isoweekday()


def schedule(days, bars, events, offset, fee=FEE, delayed=False):
    rows, occupied = [], -1
    slot = "op" if delayed else "cl"
    for month, (_, idx) in events.items():
        a = idx + offset + int(delayed)
        b = a + 2
        trade = order(bars, a, b, slot, fee, occupied)
        if trade is None:
            if 0 <= a < len(days) and b < len(days):
                occupied = len(days)
            continue
        if trade["status"] == "filled":
            occupied = trade["end"]
        controls = [order(bars, a+k, b+k, slot, 0.) for k in (-5, 5)]
        benchmark = fmean(t["net"] for t in controls) if all(controls) else None
        shifts = [[weekday(days[x+k]) - weekday(days[x]) for x in (a, b)]
                  if t else None for t, k in zip(controls, (-5, 5))]
        rows.append(dict(month=month, trade=trade, controls=controls, shift=shifts,
                         benchmark=benchmark, delta=None if benchmark is None else trade["net"]-benchmark))
    return rows


def performance(rows, years):
    nav = high = 1.
    dd = 0.
    trades = [r["trade"] for r in rows]
    for t in trades:
        for mark in t["marks"]:
            high = max(high, nav * mark)
            dd = min(dd, nav * mark / high - 1)
        nav *= 1 + t["net"]
    return dict(n=len(rows), net=fmean(t["net"] for t in trades),
                wins=fmean(t["net"] > 0 for t in trades), cagr=nav**(1/years)-1, drawdown=dd,
                nav=nav, status=dict(Counter(t["status"] for t in trades)),
                late=sum(t["end"] > t["planned_end"] for t in trades))


def summary(rows, years):
    matched = [r for r in rows if r["delta"] is not None]
    return dict(all=performance(rows, years), matched=performance(matched, years),
                benchmark=fmean(r["benchmark"] for r in matched),
                delta=fmean(r["delta"] for r in matched),
                weekday_changes=[[sum(r["shift"][k][j] != 0 for r in matched) for j in range(2)]
                                 for k in range(2)],
                any_shift=sum(any(any(s) for s in r["shift"]) for r in matched))


def hac(monthly):
    # Ratio of sums, zero score for a missing pair without compressing time.
    x = [v for v in monthly if v is not None]
    mean = fmean(x)
    u = [v - mean if v is not None else 0. for v in monthly]
    variance = sum(v*v for v in u)
    for k in range(1, 4):
        variance += 2*(1-k/4)*sum(a*b for a, b in zip(u, u[k:]))
    se = math.sqrt(variance) / len(x)
    t = mean / se
    return dict(se=se, t=t, p=.5*math.erfc(t/math.sqrt(2)))


def holm(tests):
    peak = 0.
    for j, t in enumerate(sorted(tests, key=lambda t: t["p"])):
        peak = min(1., max(peak, t["p"]*(len(tests)-j)))
        t["holm"] = peak


def research(days, bars, events, offset):
    base = schedule(days, bars, events, offset)
    double = schedule(days, bars, events, offset, 2*FEE)
    delayed = schedule(days, bars, events, offset, delayed=True)
    spans = sorted({d[:4] for d in days})
    years = (date.fromisoformat(days[-1])-date.fromisoformat(days[0])).days/365.25
    by_year = {y: sum(r["delta"] for r in base if r["month"][:4] == y and r["delta"] is not None)
               for y in spans}
    best = max(by_year, key=by_year.get)
    summaries = dict(base=summary(base, years), double=summary(double, years),
                     next_open=summary(delayed, years))
    for label, keep in [("early", lambda y: y < "2021"), ("late", lambda y: y >= "2021"),
                        ("ex_best", lambda y: y != best)]:
        # Retain only the calendar time of included years.
        duration = sum((min(date(int(y)+1, 1, 1), date.fromisoformat(days[-1])) -
                        max(date(int(y), 1, 1), date.fromisoformat(days[0]))).days
                       for y in spans if keep(y)) / 365.25
        summaries[label] = summary([r for r in base if keep(r["month"][:4])], duration)
    deltas = {r["month"]: r["delta"] for r in base}
    return dict(summary=summaries, best=best, yearly_delta_sum=by_year,
                test=hac([deltas.get(m) for m in events]),
                rows=dict(base=base, double=double, next_open=delayed))


def run():
    hashes = {p.name: hashlib.sha256(p.read_bytes()).hexdigest() for p in [RAW, CAL, HERE/"PLAN.md"]}
    assert hashes["PLAN.md"] == "3111633629d4d9e3b48d989d1242baa5f11c7d463b35a17f7c12be404aa20e70"
    assert hashes[RAW.name] == "4861241a8798840efdd5914c4ad7a3e2cf07c6ed1428e1dd550b056c3e8fa3da"
    raw = json.loads(gzip.decompress(RAW.read_bytes()))
    calendars = [[r[0] for r in raw["kline"][c+"_fqt0"] if "2015-05" <= r[0] < "2026-12"]
                 for c in FUNDS]
    days = sorted(set().union(*calendars))
    assert all(x == days for x in calendars)
    events = expiry_dates(days)
    studies = {}
    for code, symbol in FUNDS.items():
        bars = prices(raw, code, days)
        for label, offset in [("pre", -2), ("post", 0)]:
            studies[f"{code}_{symbol}_{label}"] = research(days, bars, events, offset)
    holm([s["test"] for s in studies.values()])
    for s in studies.values():
        t, table = s["test"], s["summary"]
        m = table["base"]["matched"]
        t["watch"] = (m["n"] >= 80 and m["net"] > 0 and t["t"] >= 3 and t["holm"] <= .05
                      and all(v["delta"] > 0 for v in table.values()))
    return dict(sha256=hashes, days=days, events={k: [f, days[i]] for k, (f, i) in events.items()},
                studies=studies)


if __name__ == "__main__":
    result = run()
    text = json.dumps(result, allow_nan=False, separators=(",", ":"))
    (HERE/"results.json").write_text(text.replace('{"month":', '\n{"month":')+"\n")
    for name, s in result["studies"].items():
        print(name, s["test"], s["best"])
        for k, v in s["summary"].items():
            print(k, *(f"{v[x]:.6f}" for x in ("benchmark", "delta")), v["weekday_changes"],
                  v["any_shift"], v["matched"], "all", v["all"]["n"])
