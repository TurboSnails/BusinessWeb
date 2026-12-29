"""Reprice every selected ticket using Decimal. Decompose the zero-recovery convention."""
import json
from collections import Counter
from datetime import date
from decimal import Decimal as D, ROUND_DOWN, ROUND_HALF_UP

from study408 import HERE, HOLD, read


def price(path, schedule, hold):
    bars = [None if b is None else list(map(lambda n: D(str(n)), b)) for b in path["quotes"]]
    if bars[0] is None:
        return 0., False
    entry, reference, adjusted, _, pct = bars[0]
    cap = (reference * D("1.05")).quantize(D(".01"), ROUND_DOWN)
    high = (reference * (1+pct)).quantize(D(".01"), ROUND_HALF_UP)
    size = int(D(50000) / cap / D("1.01") / 100) * 100
    if entry > cap or entry >= high or size < (200 if path["stock"][:3] == "688" else 100):
        return 0., False
    cost = size * entry
    revenue = D(0)
    for i in range(hold, len(bars)):
        if bars[i] is None:
            continue
        op, ref, ratio, _, move = bars[i]
        if op > (ref * (1-move)).quantize(D(".01"), ROUND_HALF_UP):
            revenue = cost * ratio / adjusted
            break
    days = (date.fromisoformat(schedule[i]) - date.fromisoformat(schedule[0])).days
    stamp = D(".001") if schedule[i] < "2023-08-28" else D(".0005")
    expense = max(5, cost * D(".0003")) + (max(5, revenue * D(".0003")) if revenue else 0)
    expense += (cost + revenue) / 1000 + revenue * stamp + cost * days / 18250
    return float((revenue-cost-expense)/50000), revenue == 0


def run():
    days, events = read()
    results = json.loads((HERE / "results.json").read_text())
    audit = {}
    for rule, hold in HOLD.items():
        group = [e for e in events if e["rule"] == rule and e["paths"]]
        counts = Counter(e["buy"] for e in group)
        zeros, sums = [], [0., 0.]
        for e in group:
            i = days.index(e["buy"])
            weight = 1 / len(counts) / counts[e["buy"]]
            assert len(e["paths"]) == 6
            quotes = [price(p, days[i:i+16], hold) for p in e["paths"]]
            sums[0] += quotes[0][0] * weight
            sums[1] += (quotes[0][0] - sum(t[0] for t in quotes[1:])/5) * weight
            for p, (value, failed) in zip(e["paths"][1:], quotes[1:]):
                if failed:
                    zeros.append(dict(stock=p["stock"], buy=e["buy"], planned=days[i+hold],
                                      cutoff=days[i+hold+10], boost=-weight*value/5))
        for k, v in zip(("cash","peer"), sums):
            assert abs(results[rule][k]["mean"] - v) < 1e-10
        audit[rule] = dict(repricedTickets=len(group)*6, cash=sums[0], peer=sums[1],
                           missing=zeros, zeroRecoveryBoost=sum(z["boost"] for z in zeros))
    return audit


if __name__ == "__main__":
    (HERE / "audit.json").write_text(json.dumps(run(), indent=2)+"\n")
