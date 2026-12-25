"""Account difference and opportunity-level contrasts for the frozen inventory rule."""

from collections import defaultdict
from datetime import date

import numpy as np
import pandas as pd

from data206 import CASH, CODES, HERE, B, daily, data205, read, tr, write


def events():
    return pd.read_csv(
        HERE / "events.csv", dtype={"asset": str}, float_precision="round_trip"
    )


def metrics(nav, years):
    curve = np.r_[1_000_000.0, np.array(nav) / 1000]
    return {
        "pnl": curve[-1] - curve[0],
        "annual": (curve[-1] / curve[0]) ** (1 / years) - 1,
        "dd": (curve / np.maximum.accumulate(curve) - 1).min(),
    }


def replay(mode, ds, px, orders, selected, core):
    cash = CASH
    pending = 0
    held = 0
    sold = {}
    rights = {}
    unpaid = defaultdict(int)
    log = []
    accepted = []
    blocked = []
    cost = 0.0
    base = []
    nav = []
    for i, d in enumerate(ds):
        baseline = CASH * 10 + sum(core[k]["nav"][i] for k in CODES)
        base.append(baseline)
        cash += pending
        pending = 0
        if i in rights:
            pay, amount = rights.pop(i)
            unpaid[pay] += amount
        if mode and d in selected:
            if held:
                blocked.append(d)
            else:
                assert cash >= B and not sold and not rights
                k = selected[d]
                t = orders[d][k][mode]
                if t["lots"]:
                    held = t["lots"]
                    assert held <= core[k]["inventory"][i]
                    mark = px[k][d][1]
                    cash -= t["paid"] + t["fee"]
                    cost += t["carry"] * B / 100
                    sold = {j: (n, x, f) for j, n, x, f in t["sales"]}
                    rights = {j: (pay, v) for j, pay, v in t["dist"]}
                    accepted.append(d)
        if i in sold:
            n, x, f = sold.pop(i)
            assert n <= core[k]["inventory"][i]
            held -= n
            pending = x - f
        if held and d in px[k]:
            mark = px[k][d][1]
        cash += unpaid.pop(d, 0)
        assert min(held, cash) >= 0
        value = held * 10 * mark if held else 0
        delta = cash + pending + sum(unpaid.values()) + value - CASH
        nav.append(baseline + delta * 10)
        log.append(
            [
                d,
                cash,
                pending,
                sum(unpaid.values()),
                k if held else "",
                held,
                delta,
                nav[-1],
            ]
        )
    assert not (sold or rights or held or pending or unpaid)
    years = (date.fromisoformat(ds[-1]) - date.fromisoformat(ds[0])).days / 365.25
    summary = metrics(nav, years)
    summary.update(
        entries=len(accepted),
        blocked=len(blocked),
        extra=delta / 100,
        carry=cost,
        after=delta / 100 - cost,
        annual_delta=summary["annual"] - metrics(base, years)["annual"],
        reserve=years * CASH * 0.02 / 100,
        less_reserve=delta / 100 - years * CASH * 0.02 / 100,
        incremental_dd=float(
            np.min(
                np.array([x[6] for x in log])
                - np.maximum.accumulate([max(x[6], 0) for x in log])
            )
            / 100
        ),
    )
    return {"summary": summary, "accepted": accepted, "blocked": blocked, "daily": log}


def summary(t):
    return {
        "n": len(t),
        "mean": t.net.mean(),
        "gross": t.gross.mean(),
        "same": t.same.mean(),
        "pnl": t.net.sum() * B / 100,
        "limited": int(t.limited.sum()),
        "wins": int(t.net.gt(0).sum()),
    }


def main():
    ds, px, _ = daily()
    orders = read(HERE / "orders.json.gz")
    core = read(HERE / "core.json.gz")
    t = events()
    a = t[t.chosen & t.trigger].set_index("date")
    peers = t[~t.chosen].groupby("date").mean(numeric_only=True)
    b = t[t.chosen & ~t.trigger].set_index("date")
    assert a.index.equals(peers.index) and len(a) == 107 and len(b) == 294
    a["same"] = a.net - peers.net
    accts = {
        mode: replay(mode, ds, px, orders, a.asset.to_dict(), core) for mode in tr.MODES
    }
    write(HERE / "accounts.json.gz", accts)
    compare = data205.stats204.compare
    res = {
        "baseline": replay(None, ds, px, orders, {}, core)["summary"],
        "accounts": {m: z["summary"] for m, z in accts.items()},
        "n": len(a),
        "avg": a.mean(numeric_only=True).to_dict(),
        "overall": summary(a),
        "median": a.net.median(),
        "worst": [a.net.idxmin(), a.net.min()],
        "best": [a.net.idxmax(), a.net.max()],
        "A": compare(a, peers, ds, True),
        "B": compare(a, b, ds, False),
        "before": summary(a[a.index < "2021"]),
        "after": summary(a[a.index >= "2021"]),
        "drop1": a.net.nsmallest(len(a) - 1).mean(),
        "drop10": a.net.nsmallest(len(a) - 10).mean(),
        "year": {k: summary(v) for k, v in a.groupby(a.index.str[:4])},
        "asset": {k: summary(v) for k, v in a.groupby("asset")},
    }
    write(HERE / "results.json", res)
    print(res["baseline"])
    for mode, acct in res["accounts"].items():
        print(mode, acct)
    for k in ["A", "B"]:
        print(k, res[k])


if __name__ == "__main__":
    main()
