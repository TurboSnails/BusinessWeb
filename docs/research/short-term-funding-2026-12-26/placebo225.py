"""Random calendar shifts of a five-session cash reservation; only CB profits measured."""

import json
from collections import defaultdict

import numpy as np
import pandas as pd

from account225 import inputs
from events225 import ACCOUNT, HERE, STOP, save, table


def model(days, raw):
    ix = {d: i for i, d in enumerate(days)}
    groups = defaultdict(list)
    for x in sorted(raw, key=lambda x: (-x["size"], x["code"], x["leg"] != "N")):
        if x["entry"] not in ix:
            continue
        paid = sale = 0.0
        end = -1
        if "buy" in x:
            n = 10 * int(10000 / (x["cap"] * 1.0015))
            paid = n * x["buy"] * 1.0015
            sale = n * x["sell"] * 0.9985
            end = ix[x["end"]]
        groups[ix[x["entry"]]].append((x["code"], paid, sale, end))
    # Repeated probes need only process CB or reservation entry dates.
    times = groups.keys()

    def simulate(probes):
        from heapq import heappop, heappush

        held = {}
        exits = []
        cash = 1e6
        pnl = 0.0
        count = 0
        until = -1
        for i in sorted(times | probes):
            while exits and exits[0][0] < i:
                cash += heappop(exits)[1]
            used = 0
            base = cash
            taken = set()
            for k, p, s, j in groups.get(i, ()):
                if k in taken or held.get(k, -1) >= i:
                    continue
                if base < used + 1e5:
                    break
                taken.add(k)
                used += 1e5
                if p:
                    cash -= p
                    held[k] = j
                    heappush(exits, (j, s))
                    pnl += s - p
            if i in probes and i > until and base - used >= 2e5:
                until = i + 5
                assert until < len(days)
                cash -= 2e5
                heappush(exits, (until, 2e5))
                count += 1
            assert cash >= -1e-6
        assert abs(cash + sum(v for _, v in exits) - pnl - 1e6) < 1e-5
        return pnl, count

    return simulate


def main():
    rows, etf = inputs()
    days = [d for d in etf if d >= ACCOUNT]
    ix = {d: i for i, d in enumerate(days)}
    groups = defaultdict(list)
    for i, d in enumerate(days):
        if i >= 1 and i <= ix[STOP] + 1 and i + 5 < len(days):
            groups[d[:7]].append(i)
    orders = pd.read_csv(HERE / "orders.csv.gz")
    ref = json.loads((HERE / "accounts.json").read_text())["joint"]
    simulate = model(days, rows)
    baseline = simulate(set())[0]
    assert abs(baseline - ref["reference"]["cb"]) < 1e-5
    rng = np.random.default_rng(225)
    offsets = {k: rng.integers(0, len(v), size=9999) for k, v in groups.items()}
    results = {}
    dist = {}
    for key in "SR":
        plans = []
        for code in ["511010", "511260"]:
            dates = orders.loc[
                (orders.book == "joint_" + key + code + "_base") & orders.leg.eq("G"),
                "entry",
            ].tolist()
            plans.append({ix[d] for d in dates})
        assert plans[0] == plans[1]
        plan = plans[0]
        true, count = simulate(plan)
        shifts = []
        for k, indices in groups.items():
            ixs = [j for j, i in enumerate(indices) if i in plan]
            for j in ixs:
                shifts.append(np.array(indices)[(offsets[k] + j) % len(indices)])
        assert len(shifts) == len(plan)
        arr = np.array([simulate(set(r)) for r in np.array(shifts).T.tolist()])
        delta = arr[:, 0] - baseline
        dist[key] = delta
        dist[key + "_count"] = arr[:, 1].astype(int)
        targets = {
            code: ref[key + code]["base"]["cb_change"] for code in ["511010", "511260"]
        }
        targets["reserve"] = true - baseline
        results[key] = {
            "raw": true - baseline,
            "count": count,
            "percentiles": np.quantile(delta, [0.025, 0.5, 0.975]).tolist(),
            "at_least": {
                k: float(np.mean(delta >= v - 1e-6)) for k, v in targets.items()
            },
        }
        print(key, results[key], flush=True)
    save("placebo.json", results)
    table("placebo.csv.gz", pd.DataFrame(dist))


if __name__ == "__main__":
    main()
