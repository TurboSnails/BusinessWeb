"""Measure only temporary exits of already owned monthly lots."""

import re
import sys
from bisect import bisect_left
from collections import Counter, defaultdict
from pathlib import Path

import numpy as np
import pandas as pd

HERE = Path(__file__).resolve().parent
L282 = HERE.parent / "short-term-cb-limit-2026-12-27"
sys.path.insert(0, str(L282))
import itertools

from limit282 import DS, IX, m, market

EVENT = L282 / "events.csv.gz"
RULES = [p + g for p in "DPB" for g in "AE"]
ROLL = [
    i
    for i, d in enumerate(DS)
    if "2018-02" <= d[:7] <= "2023-10" and DS[i - 1][:7] != d[:7]
]
F = 0.0015


def pools():
    o = m.read(m.SNAP)
    nt = m.read(m.NOTICE)["data"]
    terms = {r["SECURITY_CODE"]: r for r in o["cb_list"]}
    candidates = defaultdict(dict)
    coupons = defaultdict(dict)
    for k, z in o["cb_daily_cols"].items():
        t = terms[k]
        if k.startswith("404") or not t["LISTING_DATE"]:
            continue
        start = t["LISTING_DATE"][:10]
        notice, record = (nt.get(k) or [None, None])[:2]
        rate = [
            float(a)
            for a in re.findall(
                r"(\d+(?:\.\d+)?)\s*[%％]", t["INTEREST_RATE_EXPLAIN"] or ""
            )
        ]
        anniversaries = (
            [
                str((pd.Timestamp(t["VALUE_DATE"]) + pd.DateOffset(years=j)).date())
                for j in range(1, len(rate) + 1)
            ]
            if t["VALUE_DATE"]
            else []
        )
        end = anniversaries[-1] if len(anniversaries) >= 3 else "9999"
        for d, v in zip(anniversaries[:-1], rate):
            if DS[0] <= d <= DS[ROLL[-1]]:
                coupons[k][DS[bisect_left(DS, d)]] = v
        prices = {
            o["dates"][i]: (c, r)
            for i, c, r in zip(
                np.cumsum(z["d"]), m.unpack(z["c"]), m.unpack(z["r"]), strict=True
            )
        }
        last = None
        streak = 0
        for i, d in enumerate(DS[: ROLL[-2]]):
            if d < start:
                continue
            c, r = prices.get(d, (None, None))
            now = c if c else last
            streak = streak + 1 if now == last else 1
            last = now
            if (
                i + 1 not in ROLL
                or not c
                or c < 0
                or r is None
                or r <= -10000
                or streak >= 6
            ):
                continue
            until = str(np.busday_offset(d, 13, roll="forward"))
            if (notice and notice <= d and record and record <= until) or end <= until:
                continue
            candidates[i + 1][k] = (c, r)
    return candidates, coupons


def pick(pool, p):
    def score(k):
        c, r = pool[k]
        return {"D": c + 10 * r, "P": r, "B": c}[p], k

    return sorted(
        [k for k, (c, r) in pool.items() if p != "P" or c <= 130000], key=score
    )[:20]


def signals():
    df = pd.read_csv(
        EVENT, dtype=str, usecols=["day", "signal", "code", "group", "leg", "price"]
    )
    out = {}
    for x in df[df.leg == "C"].itertuples():
        assert (
            x.day < "2023-11-01"
            and DS[IX[x.day] - 1] == x.signal
            and (x.day, x.code) not in out
        )
        out[x.day, x.code] = (x.group, float(x.price))
    return out


def buy(px, ref, d, cap):
    return m.mill(px) <= cap and (d < m.CHANGE or m.mill(px) < m.bound(ref, True))


def inventory(pool, p, i, q):
    d = DS[i]
    base = {}
    status = {}
    for k in pick(pool, p):
        c = pool[k][0]
        cap = c * 12 // 10
        if d not in q.get(k, {}):
            status[k] = "missing"
            continue
        px = q[k][d][1]
        if not buy(px, c / 1000, d, cap):
            status[k] = "limit"
            continue
        n = (40000 * 1000 * 10000 // (cap * 10015 * 10)) * 10
        assert n and px * n * (1 + F) <= 40000
        base[k] = (n, 50000 - px * n * (1 + F))
        status[k] = "held"
    return base, status


def unwind(row, n, cash, quotes, coupons, end, fee, lag):
    d = row["day"]
    s = row["sell"]
    b = DS[IX[d] + lag]
    income = s * n * (1 - fee)
    cap = int((cash + income) * 1000 / (n * (1 + fee)))
    ref = row["ref"] if lag == 0 else quotes[d][1]
    if b >= m.CHANGE:
        cap = min(cap, m.bound(ref, True))
    if b < end and b in quotes:
        px = quotes[b][1 - lag]
        if buy(px, ref, b, cap):
            pnl = income - px * n * (1 + fee)
            assert cash + pnl >= -1e-7
            action = "rebuy"
            mark = b
        else:
            action = "blocked"
    else:
        action = "settle" if b == end else "absent"
    if action != "rebuy":
        mark = max(x for x in quotes if d <= x <= end)
        px = quotes[mark][1]
        pnl = income - px * n * (1 - fee)
    dist = sum(
        v for x, v in coupons.items() if d < x <= (b if action == "rebuy" else end)
    )
    return {
        "action": action,
        "price": px,
        "mark": mark,
        "cap": cap / 1000,
        "pnl": pnl - n * dist,
        "coupon": dist,
        "stale": action != "rebuy" and mark != end,
    }


def execute(base, i, j, g, q, sigs, coupons, fee=F, lag=0):
    out = []
    for k, (n, cash) in base.items():
        skip = None
        for d in DS[i + 1 : j]:
            if d == skip or (d, k) not in sigs:
                continue
            group, ref = sigs[d, k]
            if g == "E" and group != "E":
                continue
            row = {"day": d, "code": k, "group": group, "ref": ref, "n": n, "pnl": 0}
            out.append(row)
            if d not in q[k]:
                row["action"] = "nosale"
                continue
            s, c, v = q[k][d]
            if d >= m.CHANGE and m.mill(s) <= m.bound(ref, False):
                row["action"] = "floor"
                continue
            row.update(sell=s, close=c, share=n / v)
            r = unwind(row, n, cash, q[k], coupons[k], DS[j], fee, lag)
            row.update(r)
            if r["action"] != "rebuy":
                break
            cash += r["pnl"] + n * r["coupon"]
            skip = r["mark"]
    return sorted(out, key=lambda t: (t["day"], t["code"]))


def peers(events, base, q, sigs):
    for x in events:
        if "sell" not in x:
            continue
        d = x["day"]
        other = [q[k][d] for k in base if (d, k) not in sigs and d in q[k]]
        x["peers"] = len(other)
        if other:
            x["peer"] = sum((o - c) / o for o, c, v in other) / len(other)
            x["diff"] = x["pnl"] / x["n"] / x["sell"] - x["peer"]


def run():
    pools_by_i, coupons = pools()
    _, q, _, _ = market()
    sigs = signals()
    books = {}
    series = {key: [] for key in RULES}
    for p in "DPB":
        books[p] = []
        for i, j in itertools.pairwise(ROLL):
            base, st = inventory(pools_by_i[i], p, i, q)
            books[p].append({"day": DS[i], "end": DS[j], "status": st, "base": base})
            for g in "AE":
                z = {}
                for name, f, delay in [
                    ("trades", F, 0),
                    ("double", F * 2, 0),
                    ("late", F, 1),
                ]:
                    z[name] = execute(base, i, j, g, q, sigs, coupons, f, delay)
                peers(z["trades"], base, q, sigs)
                series[p + g].append(dict(month=DS[i][:7], **z))
    m.write(HERE / "books.json.gz", books)
    m.write(HERE / "events.json.gz", series)
    for k, z in series.items():
        t = [x for y in z for x in y["trades"]]
        print(k, len(z), Counter(x["action"] for x in t), sum(x["pnl"] for x in t))


if __name__ == "__main__":
    run()
