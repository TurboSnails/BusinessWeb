"""Independent reconstruction using integer mills for order limits."""

import gzip
import json
from datetime import date
from pathlib import Path
from statistics import mean

import numpy as np
import pandas as pd

HERE = Path(__file__).resolve().parent
OLD = HERE.parent / "short-term-newcb-2026-12-25"
SNAP = HERE.parent / "cbond-double-low-2026-11-30/inputs.json.gz"
NOTICE = (
    HERE.parent / "full-rebacktest-2026-12-22/alt/inputs/cb-redemption-notices.json"
)
CHANGE = "2022-08-01"
STAGES = {
    "first": ("", "2018-01-01", "2023-09-15"),
    "later": ("later_", "2023-09-16", "2026-10-15"),
}


def read(p):
    return json.loads(
        gzip.decompress(p.read_bytes()) if p.suffix == ".gz" else p.read_bytes()
    )


def write(p, x):
    raw = (
        json.dumps(
            x,
            ensure_ascii=False,
            allow_nan=False,
            indent=None if p.suffix == ".gz" else 2,
        )
        + "\n"
    ).encode()
    p.write_bytes(gzip.compress(raw, mtime=0) if p.suffix == ".gz" else raw)


def mill(price):
    v = round(price * 1000)
    assert abs(v - price * 1000) < 1e-6
    return v


def bound(price, up):
    return (mill(price) * (12 if up else 8) + 5) // 10


def unpack(col):
    a = np.array([v if v is not None else 0 for v in col], dtype=np.int64).cumsum()
    return [int(y) if x is not None else None for x, y in zip(col, a, strict=True)]


def levels(snap, codes, last):
    out = {}
    for k in codes:
        z = snap["cb_daily_cols"][k]
        data = {}
        for j, c, r in zip(
            np.cumsum(z["d"]), unpack(z["c"]), unpack(z["r"]), strict=True
        ):
            d = snap["dates"][j]
            if d > last:
                break
            if c and c > 0 and r is not None and r > -10000:
                data[d] = (c / 1000, 10 * c / (10000 + r))
        out[k] = data
    return out


def through_second(ds, prices, i):
    first = prices[ds[i]][1]
    cap = mill(first) * 105 // 100
    day = ds[i + 1]
    if day not in prices:
        return None
    last = prices[day][1]
    if mill(last) > cap or (day >= CHANGE and mill(last) >= bound(first, True)):
        return None
    return min(cap, bound(last, True)) if ds[i + 2] >= CHANGE else cap


def trade(ds, prices, i, cap):
    day = ds[i + 2]
    first = prices[ds[i]][1]
    ref = prices.get(ds[i + 1], (0, first))[1]
    if day not in prices:
        return None
    buy = prices[day][0]
    if (cap is not None and mill(buy) > cap) or (
        day >= CHANGE and mill(buy) >= bound(ref, True)
    ):
        return None
    marks = []
    for n in range(i + 2, i + 23):
        d = ds[n]
        if d in prices:
            op, cl = prices[d]
            if n >= i + 12 and (d < CHANGE or mill(op) > bound(ref, False)):
                return {
                    "buy": buy,
                    "end": d,
                    "sell": op,
                    "gross": op / buy - 1,
                    "marks": marks,
                }
            ref = cl
        marks.append(ref)
    return {
        "buy": buy,
        "end": ds[i + 22],
        "sell": 0.0,
        "gross": -1.0,
        "marks": marks[:-1],
    }


def closest(book, k):
    frame = pd.DataFrame.from_dict(
        book, orient="index", columns=["price", "value", "change"]
    )
    rank = frame.rank(method="average")
    dist = ((rank - rank.loc[k]) ** 2).sum(axis=1).to_dict()
    return sorted((c for c in book if c != k), key=lambda c: (dist[c], c))[:5]


def peers(ds, ix, q, em, info, k, d):
    i = ix[d]
    sec = ds[i + 1]
    pool = {}
    matching = {}
    for c, r in info.items():
        if (
            c not in q
            or r["listed"] > ds[i - 20]
            or (date.fromisoformat(d) - r["issue"]).days > 300
            or (r["notice"] and r["notice"] <= d)
        ):
            continue
        if not good(q, em, c, d):
            continue
        pool[c] = trade(ds, q[c], i, None)
        if (
            k[:2] == c[:2]
            and good(q, em, c, sec)
            and through_second(ds, q[c], i) is not None
        ):
            matching[c] = features(q, em, c, d, sec)
    detail = {
        "pool": len(pool),
        "wide": mean(t["gross"] if t else 0.0 for t in pool.values()),
        "wide_fill": sum(t is not None for t in pool.values()),
        "matched": None,
        "depth": len(matching),
        "failures": sum(t is not None and not t["sell"] for t in pool.values()),
    }
    if len(matching) >= 5 and good(q, em, k, sec):
        matching[k] = features(q, em, k, d, sec)
        nearest = closest(matching, k)
        chosen = {c: trade(ds, q[c], i, through_second(ds, q[c], i)) for c in nearest}
        ret = {c: (x["gross"] if x else 0.0) for c, x in chosen.items()}
        detail.update(
            matched=mean(ret.values()),
            controls=ret,
            matched_fill=sum(v is not None for v in chosen.values()),
            distance=[
                mean(abs(matching[c][j] - matching[k][j]) for c in nearest)
                for j in range(3)
            ],
        )
    failed = {
        c: {"mark": v["marks"][-1], "entry": v["buy"], "exit_cut": v["end"]}
        for c, v in pool.items()
        if v and not v["sell"]
    }
    detail["failed"] = failed
    detail["wide_mark"] = detail["wide"] + sum(
        v["mark"] / v["entry"] for v in failed.values()
    ) / len(pool)
    if detail["matched"] is not None:
        detail["matched_mark"] = (
            detail["matched"]
            + sum(
                failed[c]["mark"] / failed[c]["entry"]
                for c in chosen
                if c in failed and chosen[c]
            )
            / 5
        )
    return detail


def features(q, em, c, d, sec):
    close = q[c][sec][1]
    return [close, em[c][sec][1], close / q[c][d][1] - 1]


def good(q, em, k, d):
    return (
        k in q
        and d in q[k]
        and d in em[k]
        and abs(q[k][d][1] / em[k][d][0] - 1) <= 0.005
    )


def reconstruct(stage):
    prefix, start, stop = STAGES[stage]
    ds = read(OLD / (prefix + "calendar.json"))
    ix = {d: i for i, d in enumerate(ds)}
    snap = read(SNAP)
    notices = read(NOTICE)["data"]
    info = {
        r["SECURITY_CODE"]: {
            "listed": r["LISTING_DATE"][:10],
            "issue": date.fromisoformat(r["VALUE_DATE"][:10]),
            "notice": (notices.get(r["SECURITY_CODE"]) or [None])[0],
            "size": r["ACTUAL_ISSUE_SCALE"],
        }
        for r in snap["cb_list"]
        if r["LISTING_DATE"]
        and not r["SECURITY_CODE"].startswith("404")
        and r["LISTING_DATE"][:10] <= stop
    }
    quotes = read(OLD / (prefix + "quotes.json.gz"))
    q = {
        k: {d: (o, c) for d, o, c, v in z if o > 0 and c > 0 and v > 0}
        for k, z in quotes.items()
    }
    em = levels(snap, q, ds[-1])
    baseline = read(OLD / (prefix + "execution.json.gz"))
    pools = {
        x["code"]: x["pool"]
        for x in read(OLD / (prefix + "events.json.gz"))
        if x["status"] == "ok"
    }
    rows = []
    for d, k in sorted(
        (r["listed"], k) for k, r in info.items() if r["listed"] >= start
    ):
        if not good(q, em, k, d):
            assert k not in pools
            continue
        i = ix[d]
        row = {
            "stage": stage,
            "date": d,
            "entry": ds[i + 2],
            "venue": k[:2],
            "code": k,
            "size": info[k]["size"],
        }
        cap = through_second(ds, q[k], i)
        x = trade(ds, q[k], i, cap) if cap else None
        before = baseline["orders"][k]
        assert before["buy_day"] == row["entry"] and bool(x) == bool(before["qty"])
        if x:
            assert (
                before["sell_day"] == x["end"]
                and before["sell"] == x["sell"]
                and before["quote"] == x["buy"]
            )
            assert (
                before["marks"] == x["marks"]
                and before["cap"] == cap / 1000
                and x["sell"] > 0
            )
            row.update(**x, cap=cap / 1000)
            row.update(peers(ds, ix, q, em, info, k, d))
            assert row["pool"] == pools[k]
        rows.append(row)
    assert {x["code"] for x in rows} == set(baseline["orders"]) == set(pools)
    print(stage, len(rows), sum("buy" in x for x in rows))
    return rows


if __name__ == "__main__":
    write(HERE / "trades.json.gz", reconstruct("first") + reconstruct("later"))
