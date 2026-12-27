"""Robustness of the price decomposition and the mechanical fixed-ticket stop."""

from collections import defaultdict

import numpy as np
import pandas as pd

from limit282 import DAYS, HERE, NAV, m, market, write
from stats282 import hac, load


def scaled(x, quotes):
    byday = defaultdict(list)
    for t in x.sort_values(
        ["day", "size", "code"], ascending=[True, False, True]
    ).itertuples():
        byday[t.day].append(t)
    nav = [1e6]
    cash = 1e6
    held = {}
    fills = []
    for d in NAV:
        ticket = nav[-1] / 10
        slots = min(10, int((cash + 0.0000001) // ticket))
        for t in byday[d]:
            if not slots:
                break
            if t.code in held:
                continue
            slots -= 1
            if t.status != "filled":
                continue
            qty = int(ticket / (1.0015 * t.cap * 10)) * 10
            if qty < 10:
                continue
            cost = qty * t.buy * 1.0015
            cash -= cost
            assert cash >= -1e-6
            fills.append([t.day, t.code, qty, qty * t.sell * 0.9985 - cost])
            held[t.code] = (t, qty, t.buy)
        value = 0.0
        for k, (t, qty, last) in list(held.items()):
            if d == t.exit:
                del held[k]
                cash += t.sell * qty * 0.9985
            else:
                if d in quotes[k]:
                    last = quotes[k][d][1]
                held[k] = (t, qty, last)
                value += last * qty
        nav.append(cash + value)
    assert not held and abs(1e6 + sum(t[3] for t in fills) - nav[-1]) < 1e-5
    return {
        "terminal": nav[-1],
        "dd": float(np.min(nav / np.maximum.accumulate(nav)) - 1),
        "n": len(fills),
        "last": fills[-1][0],
    }, {"nav": nav[1:], "orders": fills}


def position_summary(trades):
    shares = [max(z["qty"] / z["buyvol"], z["qty"] / z["sellvol"]) for z in trades]
    return {
        "last": trades[-1]["day"],
        "median": float(np.median(shares)),
        "peak": max(shares),
        "over1": sum(x > 0.01 for x in shares),
    }


def pairs(x):
    matches = []
    for _, pool in x.groupby(["day", "limit", "one", "repeat"]):
        if pool.group.nunique() != 2:
            continue
        r = pool[["parity", "prev_premium", "width"]].rank()
        for i, z in pool[pool.group == "E"].iterrows():
            ranks = pool[(pool.group == "L") & (pool.stock != z.stock)].copy()
            if ranks.empty:
                continue
            ranks["distance"] = ((r - r.loc[i]) ** 2).sum(axis=1)
            y = ranks.sort_values(["distance", "code"]).iloc[0]
            matches.append(
                dict(
                    day=z.day,
                    E=z.code,
                    L=y.code,
                    **{
                        v: z[v] - y[v]
                        for v in ["equity_gap", "cb_gap", "equity_day", "cb_day", "net"]
                    },
                )
            )
    tab = pd.DataFrame(matches)
    tab.to_csv(HERE / "pairs.csv", index=False)
    a = tab.groupby("day").mean(numeric_only=True)
    return {
        "n": len(tab),
        "days": len(a),
        "diff": a.mean().to_dict(),
        "t": dict(zip(a.columns, hac(a.reindex(DAYS).fillna(0).values), strict=True)),
    }


def logs(s):
    ans = {}
    for g, z in s.groupby("group"):
        w = z[["equity_gap", "cb_gap", "equity_day", "cb_day"]].dropna()
        v = np.log1p(w)
        ans[g] = {
            "n": len(w),
            "log": v.mean().to_dict(),
            "gap_relative": (v.cb_gap - v.equity_gap).mean(),
            "day_relative": (v.cb_day - v.equity_day).mean(),
            "simple": w.mean().to_dict(),
        }
    return ans


def main():
    _, quotes, _, _ = market()
    f = load()
    fixed = m.read(HERE / "accounts.json.gz")["paths"]
    ac = {}
    paths = {}
    for k, v in fixed.items():
        sub = f[(f.leg == k[1]) & ((k[0] == "A") | (f.group == k[0]))]
        obj, paths[k] = scaled(sub, quotes)
        ac[k] = {"fixed": position_summary(v["orders"]), "scaled": obj}
    write(HERE / "variable.json.gz", paths)
    x = f[f.leg == "C"]
    reduced = (
        x[(~x.one) & (~x.repeat)]
        .sort_values(["size", "code"], ascending=[False, True])
        .drop_duplicates(["stock", "day"])
    )
    audit = {
        "accounts": ac,
        "full": logs(x),
        "reduced": logs(reduced),
        "pairs": pairs(x),
    }
    print(audit)
    write(HERE / "checks.json", audit)


if __name__ == "__main__":
    main()
