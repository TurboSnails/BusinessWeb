"""Membership snapshots are outcomes only. Attribute the fixed L-196 trades."""

from collections import defaultdict

import pandas as pd

from events207 import FEE, HERE, data, days, month_diff, read, rolls, write
from pcf207 import PREV
from stats207 import events


def classify(before, after, k):
    if before is None or after is None:
        return "unknown"
    return {
        (False, True): "added",
        (True, True): "present",
        (False, False): "absent",
        (True, False): "removed",
    }[k in before["basket"], k in after["basket"]]


def changes(ds, info):
    files = read(HERE / "pcf.json.gz")
    rows = []
    for i in rolls(ds):
        a, b = files[ds[i - 1]], files[ds[i]]
        for k, x in info.items():
            age = month_diff(ds[i], x["listed"])
            if age not in (1, 2):
                continue
            if age == 1 and ds[i][:7] == "2026-11":
                continue
            item = b["basket"].get(k) if b else None
            rows.append(
                {
                    "roll": ds[i],
                    "code": k,
                    "age": age,
                    "listed": x["listed"],
                    "state": classify(a, b, k),
                    "qty": item[0] if item else None,
                    "flag": item[1] if item else None,
                }
            )
    basket = pd.DataFrame(rows)
    basket.to_csv(HERE / "changes.csv", index=False)
    t = events().merge(
        basket[["roll", "code", "state"]], on=["roll", "code"], validate="many_to_one"
    )
    assert not t.state.isna().any()
    result = {}
    for (k, flag), g in t.groupby(["rule", "state"]):
        a = g.groupby("month").mean(numeric_only=True)
        result.setdefault(k, {})[flag] = {
            "n": len(g),
            "months": len(a),
            "net": a.net.mean(),
            "diff": (a.net - a.B_gross).mean(),
            "size": g["size"].median(),
        }
    diff = {}
    for rule, g in t.groupby("rule"):
        v = g.groupby(["month", "state"]).net.mean().unstack()
        if "added" in v and "absent" in v:
            gap = (v.added - v.absent).dropna()
            if len(gap):
                diff[rule] = {"n": len(gap), "mean": gap.mean()}
    return {
        "counts": {
            str(k): v.state.value_counts().to_dict() for k, v in basket.groupby("age")
        },
        "groups": result,
        "paired": diff,
    }


def original(ds, q):
    pos = {d: i for i, d in enumerate(ds)}
    boundary = {ds[i - 1][:7]: i for i in rolls(ds)}
    z = pd.read_csv(PREV / "pnl.csv", dtype={"code": str})
    rows = []
    for r in z.itertuples():
        if not "2020-04" <= r.date[:7] <= "2026-09":
            continue
        roll = boundary[r.date[:7]]
        start = pos[r.entry]
        end = pos[r.end]
        daily = defaultdict(float)
        assert start == pos[r.date] + 2
        levels = q[r.code]
        assert ds[start] in levels and ds[end] in levels
        mark = levels[ds[start]][0]
        last_close = levels[ds[start]][1]
        for i in range(start, end):
            tag = (
                "pre"
                if roll - 5 <= i < roll
                else "post"
                if roll <= i < roll + 5
                else "other"
            )
            nxt = levels.get(ds[i + 1])
            op = nxt[0] if nxt else last_close
            daily[tag] += r.qty * (op - mark)
            daily[tag + "_days"] += 1
            if i == start:
                daily[tag] -= r.qty * mark * FEE
            if i == end - 1:
                daily[tag] -= r.qty * op * FEE
            if nxt:
                last_close = nxt[1]
            mark = op
        assert abs(sum(daily[k] for k in ["pre", "post", "other"]) - r.pnl) < 1e-5
        rows.append(
            dict(
                code=r.code,
                entry=r.entry,
                end=r.end,
                roll=ds[roll],
                cost=r.cost,
                pnl=r.pnl,
                crosses=start < roll <= end,
                **daily,
            )
        )
    x = pd.DataFrame(rows).fillna(0)
    x.to_csv(HERE / "original.csv", index=False)

    def metrics(g):
        return {
            "n": len(g),
            "total": g.pnl.sum(),
            "mean": (g.pnl / g.cost).mean(),
            "pre": g.pre.sum(),
            "post": g.post.sum(),
            "other": g.other.sum(),
            "pre_days": int(g.pre_days.sum()),
            "post_days": int(g.post_days.sum()),
            "other_days": int(g.other_days.sum()),
        }

    return {
        "all": metrics(x),
        "cross": metrics(x[x.crosses]),
        "outside": metrics(x[~x.crosses]),
        "no_pre": metrics(x[x.pre_days.eq(0)]),
    }


def main():
    ds = days()
    info, q, _, _ = data()
    report = changes(ds, info)
    report["original"] = original(ds, q)
    write(HERE / "mechanism.json", report)
    print(report["counts"], report["groups"]["M1P"], report["paired"])
    print(report["original"])


if __name__ == "__main__":
    main()
