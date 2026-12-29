"""L-408. Offline replay of post-record equity purchases. Returns in decimal units."""
import csv
import gzip
import json
import math
from collections import defaultdict
from datetime import date
from pathlib import Path

import numpy as np

HERE = Path(__file__).resolve().parent
BUDGET, CAPITAL = 50_000, 500_000
HOLD = {"E1": 1, "E2": 5}


def read():
    with gzip.open(HERE / "inputs.json.gz") as f:
        x = json.load(f)
    assert x["calendar"][-1] == "2023-09-28" and len(x["events"]) == 1530
    return x["calendar"], x["events"]


def tax(day):
    return .0005 if day >= "2023-08-28" else .001


def fee(gross):
    return max(5, gross * .0003)


def trade(path, days, hold):
    q = path["quotes"]
    failed = dict(filled=False, net=0., gross=0., stress=0., shares=0, debit=0., credit=0.,
                  exit=None, delay=0, unresolved=False)
    if not q[0]:
        return failed
    op, ref, adj, _, ratio = q[0]
    limit = math.floor(ref * 105 + 1e-7) / 100
    upper = math.floor(ref * (1 + ratio) * 100 + .5000001) / 100
    shares = int(BUDGET / (limit * 1.01) // 100) * 100
    if op > limit or op >= upper or shares < (200 if path["stock"].startswith("688") else 100):
        return failed
    principal = shares * op
    debit = principal * 1.001 + fee(principal)
    assert debit <= BUDGET
    exit_index = None
    for i in range(hold, hold + 11):
        if q[i]:
            px, ref, _, _, ratio = q[i]
            lower = math.floor(ref * (1 - ratio) * 100 + .5000001) / 100
            if px > lower:
                exit_index = i
                break
    i = exit_index if exit_index is not None else hold + 10
    sale = principal * q[i][2] / adj if exit_index is not None else 0.
    credit = sale * (1 - .001 - tax(days[i])) - fee(sale) if sale else 0.
    cash_cost = principal * .02 * (date.fromisoformat(days[i]) - date.fromisoformat(days[0])).days / 365
    net = (credit - debit - cash_cost) / BUDGET
    return dict(filled=True, net=net, gross=(sale-principal)/BUDGET,
                stress=net-.001*(principal+sale)/BUDGET, shares=shares, debit=debit,
                credit=credit, exit=days[i], delay=i-hold, unresolved=exit_index is None)


def generate(days, events, rule):
    index = {d: k for k, d in enumerate(days)}
    orders = []
    for event in events:
        if event["rule"] != rule or not event["paths"]:
            continue
        row = {k: v for k, v in event.items() if k != "paths"}
        paths = event["paths"]
        i = index[event["buy"]]
        assert event["disclosed"] < event["sub"] and days[index[event["sub"]]-1] == event["record"]
        assert i == index[event["sub"]] + int(rule == "E2")
        results = [trade(p, days[i:i+16], HOLD[rule]) for p in paths]
        row.update(results[0])
        row.update(liquidity=paths[0]["factors"][1], matched=len(paths) == 6,
                   peers=" ".join(p["stock"] for p in paths[1:]),
                   peerFills=sum(r["filled"] for r in results[1:]),
                   peerFailures=sum(r["unresolved"] for r in results[1:]))
        for key in ("net", "stress"):
            row[key + "Diff"] = (row[key] - sum(r[key] for r in results[1:])/5
                                  if row["matched"] else None)
        orders.append(row)
    return orders


def account(days, orders, events):
    paths = {e["code"]: e["paths"][0] for e in events if e["paths"]}
    # A bond code appears twice across strategies, so callers pass only their strategy.
    schedule = defaultdict(list)
    for o in orders:
        schedule[o["buy"]].append(o)
    balance = peak = CAPITAL
    drawdown = 0.
    pending = {}
    skipped = filled = 0
    for i, day in enumerate(days):
        available = balance
        for o in sorted(schedule[day], key=lambda r: (-r["liquidity"], r["stock"])):
            if available < BUDGET or o["stock"] in pending:
                skipped += 1
                continue
            available -= BUDGET
            if not o["filled"]:
                continue
            q = paths[o["code"]]["quotes"]
            balance -= o["debit"]
            pending[o["stock"]] = [o, i, q, q[0][2]]
            filled += 1
        marked = 0.
        for stock, pos in list(pending.items()):
            order, buy, quotes, latest = pos
            if day == order["exit"]:
                balance += order["credit"]
                del pending[stock]
            else:
                if quotes[i-buy]:
                    pos[3] = quotes[i-buy][3]
                marked += order["shares"] * quotes[0][0] * pos[3] / quotes[0][2]
        nav = balance + marked
        peak = max(peak, nav)
        drawdown = min(drawdown, nav/peak - 1)
    assert not pending
    return dict(filled=filled, skipped=skipped, ending=balance, total=balance/CAPITAL-1,
                drawdown=drawdown)


def daily(orders, key):
    grouped = defaultdict(list)
    for o in orders:
        if o[key] is not None:
            grouped[o["buy"]].append(o[key])
    return {d: sum(x)/len(x) for d, x in grouped.items()}


def stats(series, days):
    # Ratio of summed returns to number of active days on a complete trading calendar.
    n = len(series)
    mean = sum(series.values())/n
    z = np.array([series[d] - mean if d in series else 0. for d in days])
    w = np.array([int(d in series) for d in days])
    variance = z @ z + 2 * sum((1-lag/11) * (z[lag:] @ z[:-lag]) for lag in range(1, 11))
    t = float(mean*n/math.sqrt(variance))
    rng = np.random.Generator(np.random.PCG64(408))
    blocks, rest = divmod(len(days), 11)
    loc = rng.integers(len(days), size=(9999, blocks + 1))
    def sample(v):
        c = np.cumsum(np.r_[0, v, v[:10]])
        total = (c[loc[:, :-1]+11] - c[loc[:, :-1]]).sum(axis=1)
        return total + (c[loc[:, -1]+rest] - c[loc[:, -1]])
    shifts = sample(z)/sample(w)
    return dict(mean=mean, t=t, ci=(mean+np.quantile(shifts,[.025,.975])).tolist(),
                p=(1+int(np.count_nonzero(shifts>=mean)))/10000)


def summary(days, orders, events):
    n = len(orders)
    out = dict(signals=n, filled=sum(o["filled"] for o in orders),
               matched=sum(o["matched"] for o in orders), delayed=sum(o["delay"]>0 for o in orders),
               failed=sum(o["unresolved"] + o["peerFailures"] for o in orders),
               gross=float(np.mean(list(daily(orders,"gross").values()))),
               account=account(days, orders, events))
    for field, key in [("cash", "net"), ("peer", "netDiff")]:
        panel = daily(orders, key)
        q = stats(panel, days)
        q.update(n=len(panel), trimmed=float(np.mean(sorted(panel.values())[:-10])),
                 stress=float(np.mean(list(daily(orders, key.replace("net","stress")).values()))),
                 win=float(np.mean(np.array(list(panel.values())) > 0)))
        for name, before in [("early", True), ("late", False)]:
            rows = [o for o in orders if (o["sub"] < "2021") == before]
            q[name] = float(np.mean(list(daily(rows, key).values())))
        out[field] = q
    out["p"] = max(out["cash"]["p"], out["peer"]["p"])
    return out


def main():
    days, events = read()
    out, ledger = {}, []
    for rule in HOLD:
        selected = [e for e in events if e["rule"] == rule]
        orders = generate(days, selected, rule)
        out[rule] = summary(days, orders, selected)
        ledger.extend(orders)
    left = 0.
    for m, r in enumerate(sorted(out.values(), key=lambda x: x["p"])):
        left = max(left, min(1., (2-m)*r["p"]))
        r["holm"] = left
        r["observe"] = (r["filled"] >= .85*r["signals"] and r["matched"] >= .95*r["signals"]
                        and r["account"]["total"] > 0 and not r["failed"] and left <= .05
                        and all(x["n"] >= 100 and x["mean"] >= .0025 and x["t"] >= 3
                                and min(x[k] for k in ["early","late","stress","trimmed"]) > 0
                                for x in (r["cash"],r["peer"])))
    (HERE/"results.json").write_text(json.dumps(out, indent=2, allow_nan=False)+"\n")
    with (HERE/"orders.csv").open("w") as f:
        writer = csv.DictWriter(f, fieldnames=list(ledger[0]), lineterminator="\n")
        writer.writeheader()
        writer.writerows(ledger)


if __name__ == "__main__":
    main()
