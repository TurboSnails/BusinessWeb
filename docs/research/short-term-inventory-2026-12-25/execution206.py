"""Cash-funded add-on purchases, using only carried shares on the sell side."""

from datetime import date

import numpy as np
import pandas as pd

from data206 import (
    CODES,
    HERE,
    MORNING,
    ORDERS,
    SIGNALS,
    B,
    daily,
    md,
    read,
    size,
    tr,
    write,
)


def event(k, i, ds, am, pm, refs, div, available, mode):
    bp = 6 if mode == "double" else 3
    start = 11 if mode == "late" else 1
    worst = mode == "worst"
    day = ds[i]
    if day == "2016-01-07":
        am = am[:7] + [[0] * 6] * 14
    valid = not md.data203.issue(am[0])
    if k == "510500" and day == tr.SPLIT:
        valid = False
    p = am[0][3] if valid else None
    target, cap = size(B, p, bp) if valid else (0, 0)
    n, paid, fee = tr.execute(
        am[start : start + 10],
        min(target, available),
        True,
        cap,
        refs[i],
        tr.guard(k, day),
        bp,
        worst,
    )
    assert n <= available and paid + fee <= B
    left = n
    sales = []
    dist = []
    end = i
    carry = proceeds = 0
    fees = fee
    for j in range(i, len(ds)):
        if not left:
            break
        end = j
        d = ds[j]
        if j > i and d in div:
            ticks, pay = div[d]
            dist.append([j, pay, left * ticks * 10])
        if d == "2016-01-04":
            continue
        sold, amount, f = tr.execute(
            pm[j][:10], left, False, None, refs[j], tr.guard(k, d), bp, worst
        )
        assert sold <= left <= available
        if sold:
            sales.append([j, sold, amount, f])
            held = max(1, (date.fromisoformat(d) - date.fromisoformat(day)).days)
            carry += paid * sold / n * held * 0.02 / 365
            left -= sold
            proceeds += amount
            fees += f
        assert not (left and k == "510500" and d == tr.SPLIT)
    assert not left
    gross = proceeds - paid + sum(x[2] for x in dist)
    return {
        "p": p,
        "inventory": available,
        "target": target,
        "lots": n,
        "paid": paid,
        "fee": fee,
        "sales": sales,
        "dist": dist,
        "end": end,
        "gross": gross / B,
        "net": (gross - fees) / B,
        "weight": paid / B,
        "fees": fees / B,
        "carry": carry / B,
    }


def bridge(t, prev, i, k, ds, px):
    if not prev["lots"]:
        return [0.0, 0.0, 0.0, 0.0]
    j = i
    while ds[j] not in px[k]:
        j += 1
    value = sum(x[2] for x in prev["sales"]) + sum(
        x[2] for x in prev["dist"] if x[0] > j
    )
    mult = prev["lots"] * 10
    paper = (value - px[k][ds[j]][0] * mult) / B
    mark = (value - t["p"] * mult) / B if t["p"] else 0.0
    at_fill = (value - t["paid"] * prev["lots"] / t["lots"]) / B if t["lots"] else 0.0
    same_size = t["gross"] * prev["lots"] / t["lots"] if t["lots"] else 0.0
    return [paper, mark, at_fill, same_size]


def main():
    ds, px, div = daily()
    sig = read(SIGNALS)
    old = read(ORDERS)
    core = read(HERE / "core.json.gz")
    rows = []
    orders = {}
    with np.load(MORNING) as windows, np.load(md.TAPE) as tapes:
        for k in CODES:
            refs = tr.limits(k, ds, px[k], div[k])
            pm = tapes[k].tolist()
            for i, am in zip(windows["dates"].tolist(), windows[k].tolist()):
                d = ds[i - 1]
                r = sig[d]
                if k not in r["wait"]:
                    continue
                chosen = r["asset"] == k
                trigger = "N" in r["flags"]
                if not chosen and not trigger:
                    continue
                row = {
                    "signal": d,
                    "date": ds[i],
                    "asset": k,
                    "chosen": chosen,
                    "trigger": trigger,
                }
                record = {}
                for mode in tr.MODES:
                    t = event(
                        k, i, ds, am, pm, refs, div[k], core[k]["inventory"][i], mode
                    )
                    record[mode] = t
                    for col in ("gross", "net", "fees", "weight", "carry"):
                        row[("" if mode == "base" else mode + "_") + col] = t[col]
                    if mode == "base":
                        row.update(
                            delayed=int(t["end"] > i),
                            limited=int(t["inventory"] < t["target"]),
                            empty=int(not t["lots"]),
                        )
                        row["paper"], row["mark"], row["at_fill"], row["same_size"] = (
                            bridge(t, old[d]["wait"][k], i, k, ds, px)
                        )
                rows.append(row)
                orders.setdefault(ds[i], {})[k] = record
    write(HERE / "orders.json.gz", orders)
    df = pd.DataFrame(rows).sort_values(["date", "asset"])
    df.to_csv(HERE / "events.csv", index=False)
    print(
        df.groupby(["chosen", "trigger"])[
            [
                "net",
                "gross",
                "paper",
                "mark",
                "at_fill",
                "same_size",
                "weight",
                "limited",
                "delayed",
                "empty",
            ]
        ]
        .mean()
        .to_string()
    )


if __name__ == "__main__":
    main()
