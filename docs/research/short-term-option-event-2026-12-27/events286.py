"""Only the scheduled date and S close can affect the order. Controls are retrospective."""

from bisect import bisect_left, bisect_right
from datetime import date

import numpy as np
from scipy.stats import rankdata

from panel286 import PAIR, read, write

RULES = [k + "_" + p for k in PAIR for p in ("CPI", "PMI")]
SCENARIOS = ["main", "double", "avg", "late", "adverse"]


def gap(a, b):
    return (date.fromisoformat(b) - date.fromisoformat(a)).days


def leg(b, e, scenario):
    def px(row, entry):
        o, h, l, v, amt = row[:5]
        if not v or not o:
            return None
        assert l <= o <= h and abs(o * 5 - round(o * 5)) < 1e-6
        if scenario == "avg":
            a = amt * 100 / v
            assert l - 0.011 <= a <= h + 0.011, (a, row)
            return a
        if scenario == "adverse":
            return h if entry else l
        return o

    buy = px(b, True)
    sell = px(e, False)
    drag = 140 if scenario == "double" else 70
    if buy is None:
        return {"net": 0, "gross": 0, "entry": 0, "exit": 0, "both": False}
    debit = 100 * buy + drag
    cash = max(0, 100 * (sell or 0) - drag)
    return {
        "net": cash - debit,
        "gross": 100 * ((sell or 0) - buy),
        "entry": debit,
        "exit": cash,
        "both": cash > 0,
    }


def features(b):
    c, p, f = b["quotes"][0]
    return b["days"], (c[6] + p[6]) / f[6], abs(b["K"] / f[6] - 1)


def matched(i, eligible, features_at):
    candidates = [
        j
        for j in eligible
        if 5 <= abs(i - j) <= 252 and abs(features_at[i][0] - features_at[j][0]) <= 5
    ]
    if len(candidates) < 5:
        return []
    rank = rankdata(
        [features_at[j] for j in [i, *candidates]], axis=0, method="average"
    )
    diff = np.abs(rank[1:] - rank[0]).sum(axis=1)
    return [
        j
        for _, _, j in sorted(
            (v, abs(i - j), j) for j, v in zip(candidates, diff, strict=True)
        )[:5]
    ]


def ticket(ds, i, b, h):
    q = b["quotes"]
    K = b["K"]
    ref = q[0][2][6]
    out = {
        "B": ds[i],
        "S": ds[i - 1],
        "E": ds[i + h],
        "h": h,
        "ym": b["ym"],
        "K": K,
        "ref": ref,
        "days": b["days"],
    }
    for name in SCENARIOS:
        a = 1 + int(name == "late")
        pair = [leg(q[a][j], q[a + h][j], name) for j in (0, 1)]
        out[name] = {k: sum(t[k] for t in pair) / (ref * 100) for k in ("net", "gross")}
        if name == "main":
            out["legs"] = pair
            out["net_yuan"] = sum(x["net"] for x in pair)
            out["all"] = all(x["both"] for x in pair)
    assert q[1][2][0] and q[h + 1][2][0]
    f, g = q[1][2][0], q[h + 1][2][0]
    out["move"] = abs(g - f) / ref
    out["intrinsic"] = (abs(g - K) - abs(f - K)) / ref
    out["residual"] = out["main"]["gross"] - out["intrinsic"]
    if h == 2:
        out["early"] = sum(leg(q[1][j], q[2][j], "main")["gross"] for j in (0, 1)) / (
            ref * 100
        )
    return out


def run():
    raw = read("panel.json.gz")
    ds = raw["dates"]
    items = sorted(
        (d, name, z["stamp"])
        for z in read("calendar.json").values()
        for name, days in z["events"].items()
        for d in days
        if d <= ds[-1]
    )
    releases = {d for d, _, _ in items}
    deals = {}
    skipped = {}
    ordinary = {}
    for k, arr in raw["panel"].items():
        books = {i: arr[d] for i, d in enumerate(ds) if d in arr and arr[d]["active"]}
        info = {i: features(b) for i, b in books.items()}
        pool = {}
        for i in books:
            for h in (1, 2):
                if not any(ds[i] <= r <= ds[i + h] for r in releases):
                    pool.setdefault((h, gap(ds[i], ds[i + h])), []).append(i)
        for typ in ["CPI", "PMI"]:
            key = k + "_" + typ
            deals[key] = []
            skipped[key] = []
            for d, name, stamp in items:
                if name != typ:
                    continue
                i = bisect_left(ds, d) - 1
                h = bisect_right(ds, d) - i
                reason = None
                if i not in books or i + h >= len(ds):
                    reason = "no_contract"
                elif gap(ds[i], ds[i + h]) > 5:
                    reason = "long"
                elif ds[i - 1] <= stamp:
                    reason = "stamp"
                if reason:
                    row = {"d": d, "reason": reason}
                    if reason == "stamp":
                        row["sample"] = ticket(ds, i, books[i], h)
                    skipped[key].append(row)
                    continue
                t = ticket(ds, i, books[i], h)
                t.update(release=d, stamp=stamp)
                ids = matched(i, pool.get((h, gap(ds[i], ds[i + h])), []), info)
                t["controls"] = []
                for j in ids:
                    ident = k + "-" + ds[j] + "-" + str(h)
                    t["controls"].append(ident)
                    if ident not in ordinary:
                        ordinary[ident] = ticket(ds, j, books[j], h)
                deals[key].append(t)
            print(
                key,
                len(deals[key]),
                sum(bool(x["controls"]) for x in deals[key]),
                sum(x["all"] for x in deals[key]),
            )
    write("trades.json.gz", {"events": deals, "others": ordinary, "excluded": skipped})


if __name__ == "__main__":
    run()
