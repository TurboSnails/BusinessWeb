"""L-297. Account in 1e-7 CNY, prices in mills. One passive and one temporary-exit account per scenario."""

import json
import sys
from collections import Counter, defaultdict
from datetime import date
from pathlib import Path

import numpy as np
import pandas as pd

HERE = Path(__file__).resolve().parent
OLD = HERE.parent / "short-term-cb-exit-2026-12-27"
sys.path.insert(0, str(OLD))
# isort: split
import exit283 as old

U = 10_000_000
SEED = 1_000_000 * U
DAYS = old.DS[old.ROLL[0] : old.ROLL[-1] + 1]
MONTHS = {old.DS[i] for i in old.ROLL}
RULE = "2022-08-01"
MODES = ["scheduled", "notice", "bridge", "stress", "checked", "slip"]


def dump(name, obj):
    (HERE / name).write_text(
        json.dumps(obj, ensure_ascii=False, allow_nan=False, indent=2) + "\n"
    )


def table(name, rows):
    pd.DataFrame(rows).to_csv(
        HERE / (name + ".csv.gz"),
        index=False,
        compression={"method": "gzip", "mtime": 0},
    )


def size(cap):
    return (40000 * U // (cap * 10015 * 10)) * 10


def prepare():
    pools, coupons = old.pools()
    _, q, _, _ = old.market()
    sig = old.signals()
    books = old.m.read(OLD / "books.json.gz")["P"]
    series = old.m.read(OLD / "events.json.gz")["PA"]
    targets = {}
    prior = {}
    gaps = []
    for i, b, z in zip(old.ROLL[:-1], books, series, strict=True):
        d, e = b["day"], b["end"]
        base, st = old.inventory(pools[i], "P", i, q)
        assert st == b["status"] and {k: list(v) for k, v in base.items()} == b["base"]
        targets[d] = [
            (k, pools[i][k][0] * 12 // 10, st[k]) for k in old.pick(pools[i], "P")
        ]
        for k in base:
            if e not in q[k]:
                gaps.append((d, e, k))
        calculated = old.execute(base, i, old.IX[e], "A", q, sig, coupons)
        for a, r in zip(calculated, z["trades"], strict=True):
            assert all(r[key] == val for key, val in a.items())
            prior[a["day"], a["code"]] = a["pnl"]
    assert len(prior) == 280 and len(gaps) == 32 and len(targets) == 68
    nt = old.m.read(old.m.NOTICE)["data"]
    notice = {k: v[0] for k, v in nt.items() if v and v[0]}
    notice["128114"] = "2023-07-29"
    bg = dict(old.m.read(old.m.SNAP)["cs_000832"])
    return q, coupons, sig, targets, prior, gaps, notice, bg


def limits(day, ref):
    if day < RULE:
        return 0, 10**9
    return (8 * ref + 5) // 10, (12 * ref + 5) // 10


def days_value(x):
    return (date.fromisoformat(x) - date.fromisoformat(DAYS[0])).days


def summarize(values):
    v = np.asarray(values, float)
    draw = v / np.maximum.accumulate(np.r_[1e6, v])[1:] - 1
    return {
        "end": float(v[-1]),
        "annual": float((v[-1] / 1e6) ** (365 / days_value(DAYS[-1])) - 1),
        "dd": float(draw.min()),
        "trough": DAYS[int(draw.argmin())],
    }


def simulate(data, mode, active):
    q, coupons, sig, targets, prior, _, notice, _ = data
    if mode in ("checked", "slip"):
        notice = notice | {
            "113008": "2020-12-23",
            "127003": "2022-05-20",
            "128013": "2022-07-11",
        }
    name = mode + ("_exit" if active else "_hold")
    cash = SEED
    coupon = 0
    holding = Counter()
    last = {}
    pending = set()
    budgets = {}
    fees = Counter()
    metrics = Counter()
    ops = []
    orders = []
    nav = []
    attempts = []
    missed = set(prior)
    slip = 50 if mode in ("stress", "slip") else 0
    allow = mode == "bridge"

    def quote(k):
        if day not in q.get(k, {}):
            return None
        o, c, v = q[k][day]
        return round(o * 1000), round(c * 1000), v

    def known(k):
        return (
            mode in ("notice", "stress", "checked", "slip")
            and notice.get(k, "9999") < day
        )

    def fill(k, n, px, tag):
        nonlocal cash
        fee = abs(n) * px * 15
        value = px * n * 10000
        cash -= value + fee
        fees["temporary" if tag in ("open", "back") else "inventory"] += fee
        holding[k] += n
        assert n and holding[k] >= 0 and cash >= 0, (day, name, cash, k)
        ops.append((name, day, k, tag, n, px, cash))
        if not holding[k]:
            del holding[k]

    for day in DAYS:
        distribution = sum(
            round(coupons[k].get(day, 0) * U) * n
            for k, n in holding.items()
            if k not in pending
        )
        coupon += distribution
        start = cash
        reserved = 0
        opened = {}
        if day in MONTHS:
            # New order reservations are computed before seeing the close or using sale proceeds.
            desired = {}
            budgets = {}
            for k, cap, status in targets.get(day, []):
                n = size(cap)
                need = max(0, n - holding[k]) * cap * 10015
                if known(k):
                    reason = "notice"
                elif k in pending:
                    reason = "pending"
                elif not allow and reserved + need > start:
                    reason = "cash"
                else:
                    reserved += need
                    reason = status
                    if status == "held":
                        px = quote(k)[1]
                        assert px <= cap
                        desired[k] = n
                        budgets[k] = 50000 * U - px * n * 10015
                attempts.append((name, day, k, n, cap, holding[k], start, need, reason))
                metrics[reason] += 1
            metrics["peakBridge"] = max(metrics["peakBridge"], reserved - start)
            pending.update(k for k in holding if k not in desired)
        else:
            pending.update(k for k in holding if known(k))
            desired = {k: n for k, n in holding.items() if k not in pending}
            if active:
                for k, n in sorted(desired.items()):
                    if (day, k) not in sig:
                        continue
                    row = quote(k)
                    ref = round(sig[day, k][1] * 1000)
                    floor, ceiling = limits(day, ref)
                    if not row or (op := row[0] * (10000 - slip) // 10000) <= floor:
                        continue
                    fill(k, -n, op, "open")
                    proceeds = n * op * 9985
                    cap = min(ceiling, (budgets[k] + proceeds) // (n * 10015))
                    opened[k] = (n, cap, ceiling, proceeds, op)
                    del desired[k]
                    missed.discard((day, k))
                # All open fills occur before reserving close rebuys, with no close proceeds.
                for k, (n, cap, ceiling, proceeds, op) in opened.items():
                    cost = cap * n * 10015
                    px = (quote(k)[1] * (10000 + slip) + 9999) // 10000
                    if reserved + cost > cash:
                        reason = "cash"
                    else:
                        reserved += cost
                        reason = "back" if px <= cap and px < ceiling else "limit"
                    if reason == "back":
                        desired[k] = n
                        budgets[k] += proceeds - n * px * 10015
                    else:
                        metrics["unfilled"] += 1
                    orders.append(
                        (name, day, k, n, op, cap, px, reason, proceeds, cost, cash)
                    )
        before_close = cash
        assert allow or reserved <= before_close
        # Liquidate only at actual quotes. Failed orders stay blocked until executable.
        for k, n in sorted(holding.items()):
            excess = n - desired.get(k, 0)
            if excess <= 0:
                continue
            row = quote(k)
            floor, _ = limits(day, last[k][1])
            if not row or row[1] <= floor:
                pending.add(k)
                metrics["blockedDays"] += 1
                continue
            fill(
                k,
                -excess,
                row[1],
                "defer" if last[k][0] != DAYS[old.IX[day] - old.ROLL[0] - 1] else "out",
            )
            pending.discard(k)
        for k, n in sorted(desired.items()):
            if holding[k] < n:
                tag = "back" if k in opened else "in"
                px = (
                    (quote(k)[1] * (10000 + slip) + 9999) // 10000
                    if tag == "back"
                    else quote(k)[1]
                )
                fill(k, n - holding[k], px, tag)
        for k in holding:
            if row := quote(k):
                last[k] = (day, row[1])
        value = sum(n * last[k][1] * 10000 for k, n in holding.items())
        blocked = sum(holding[k] * last[k][1] * 10000 for k in pending)
        assert pending <= holding.keys()
        nav.append(
            (
                name,
                day,
                cash,
                coupon,
                value,
                blocked,
                before_close,
                reserved,
                (cash + value + coupon) / U,
            )
        )
    frozen = [
        {
            "code": k,
            "qty": holding[k],
            "date": last[k][0],
            "price": last[k][1] / 1000,
            "notice": notice.get(k),
        }
        for k in sorted(holding)
    ]
    assert set(holding) == pending
    summary = summarize([r[-1] for r in nav])
    summary.update(
        cash=cash / U,
        coupon=coupon / U,
        face=(cash + coupon) / U + sum(holding.values()) * 100,
        zero=(cash + coupon) / U,
        minCash=min(r[2] for r in nav) / U,
        peakFrozen=max(r[5] for r in nav) / U,
        bridge=metrics.pop("peakBridge", 0) / U,
        cost={k: v / U for k, v in fees.items()},
        counts=dict(metrics),
        sales=len(orders),
        missed=len(missed),
        missedPnl=sum(prior[k] for k in sorted(missed)),
        frozen=frozen,
    )
    return summary, nav, ops, orders, attempts


def run():
    data = prepare()
    q, _, _, _, prior, gaps, notice, bg = data
    summary = {
        "prior": sum(prior.values()),
        "index": summarize([bg[d] / bg[DAYS[0]] * 1e6 for d in DAYS]),
        "accounts": {},
        "diff": {},
    }
    cols = {
        "nav": "account day cash coupon value frozen before reserved equity",
        "fills": "account day code tag qty px cash",
        "exits": "account day code qty op cap close reason proceeds need before",
        "ranks": "account day code qty cap old start need reason",
    }
    tables = defaultdict(list)
    for mode in MODES:
        lines = []
        for act in [False, True]:
            s, *rows = simulate(data, mode, act)
            name = rows[0][0][0]
            summary["accounts"][name] = s
            lines.append(np.array([r[-1] for r in rows[0]]))
            for k, rr in zip(cols, rows, strict=True):
                tables[k].extend(rr)
        diff = lines[1] - lines[0]
        summary["diff"][mode] = {
            "total": float(diff[-1]),
            "recent": float(diff[-1] - diff[DAYS.index(RULE) - 1]),
            "annual": float(diff[-1] / 1e6 * 12 / 68),
            "worst": float(min(diff - np.maximum.accumulate(diff))),
        }
    for k, v in cols.items():
        table(k, pd.DataFrame(tables[k], columns=v.split()))
    table(
        "gaps",
        [
            {
                "start": d,
                "due": e,
                "code": k,
                "last": max(z for z in q[k] if z < e),
                "resume": min((z for z in q[k] if e < z <= DAYS[-1]), default=None),
                "notice": notice.get(k),
            }
            for d, e, k in gaps
        ],
    )
    dump("results.json", summary)


if __name__ == "__main__":
    run()
