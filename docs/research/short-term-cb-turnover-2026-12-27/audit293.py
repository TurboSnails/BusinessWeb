"""Standalone replay from calendar, term and quote archives; no strategy code imports."""

import gzip
import json
import re
from collections import Counter
from pathlib import Path

import numpy as np
import pandas as pd

HERE = Path(__file__).resolve().parent
LAB = HERE.parent
FIRST = LAB / "short-term-newcb-2026-12-25"
UNIT = 10**7


def read(path):
    raw = path.read_bytes()
    return json.loads(gzip.decompress(raw) if path.suffix == ".gz" else raw)


def source():
    dates = sorted(
        set(read(FIRST / "calendar.json") + read(FIRST / "later_calendar.json"))
    )
    calendar = pd.Index(dates)
    months = (
        pd.Series(dates, index=calendar.str[:7])
        .groupby(level=0)
        .first()
        .loc["2018-02":"2026-11"]
        .tolist()
    )
    tape = {}
    for f in (
        FIRST / "quotes.json.gz",
        FIRST / "later_quotes.json.gz",
        LAB / "short-term-cb-decisions-2026-12-25/quotes.json.gz",
    ):
        for k, rows in read(f).items():
            for day, o, c, v in rows:
                if months[0] <= day <= months[-1] and min(o, c, v) > 0:
                    tape[k, day] = (round(1000 * o), round(1000 * c), v)
    snap = read(LAB / "cbond-double-low-2026-11-30/inputs.json.gz")
    notices = read(
        LAB / "full-rebacktest-2026-12-22/alt/inputs/cb-redemption-notices.json"
    )["data"]
    terms = {
        z["SECURITY_CODE"]: z
        for z in snap["cb_list"]
        if not z["SECURITY_CODE"].startswith("404") and z["LISTING_DATE"]
    }
    prices = {}
    for k, src in snap["cb_daily_cols"].items():
        if k not in terms:
            continue
        ix = np.array(snap["dates"])[np.cumsum(src["d"], dtype=int)]
        f = pd.DataFrame({"c": src["c"], "r": src["r"]}, index=ix, dtype=float).cumsum()
        f = f.reindex(calendar[calendar >= terms[k]["LISTING_DATE"][:10]])
        f["flat"] = f.c.ffill().diff().abs().rolling(5).sum() == 0
        prices[k] = f
    monthends = [dates[dates.index(start) - 1] for start in months[:-1]]
    pools = {}
    coupons = {}
    issued = {}
    for k, t in terms.items():
        issued[k] = round(t["ACTUAL_ISSUE_SCALE"] * 1e8 / t["PAR_VALUE"])
        rates = [
            float(s)
            for s in re.findall(
                r"(\d+(?:\.\d+)?)\s*[%％]", t["INTEREST_RATE_EXPLAIN"] or ""
            )
        ]
        dates_due = (
            [
                str((pd.Timestamp(t["VALUE_DATE"]) + pd.DateOffset(years=j + 1)).date())
                for j in range(len(rates))
            ]
            if t["VALUE_DATE"]
            else []
        )
        coupons[k] = {
            calendar.searchsorted(d): v
            for d, v in zip(dates_due[:-1], rates, strict=False)
        }
        if k not in prices:
            continue
        a, b = (notices.get(k) or [None, None])[:2]
        for d, z in prices[k].loc[prices[k].index.intersection(monthends)].iterrows():
            if not (z.c > 0 and z.r > -10000 and not z.flat):
                continue
            end = str((pd.Timestamp(d) + pd.offsets.BDay(13)).date())
            if a and b and a <= d and b <= end:
                continue
            if len(dates_due) >= 3 and dates_due[-1] <= end:
                continue
            pools.setdefault(d, {})[k] = (int(z.c), int(z.r))
    return dates, months, tape, pools, coupons, issued


def sell(k, d, o, c, n, cash, prev, end_idx, dates, tape, cp, fee=15, lag=0):
    if d >= "2022-08-01" and o <= (4 * prev + 2) // 5:
        return "floor", 0, cash, False
    start = dates.index(d)
    pos = start + lag
    inc = o * n * (10000 - fee)
    quote = tape.get((k, dates[pos]))
    ask = quote[0] if lag and quote else c
    ref = c if lag else prev
    cost = ask * n * (10000 + fee)
    status = "rebuy"
    if pos == end_idx:
        status = "settle"
    elif not quote:
        status = "absent"
    elif cash + inc < cost or (
        dates[pos] >= "2022-08-01" and ask >= (6 * ref + 2) // 5
    ):
        status = "blocked"
    stale = False
    if status != "rebuy":
        pos = end_idx
        while (k, dates[pos]) not in tape:
            pos -= 1
        stale = pos != end_idx
        cost = tape[k, dates[pos]][1] * n * (10000 - fee)
        pos = end_idx
    coupons = sum(v for j, v in cp[k].items() if start < j <= pos)
    return status, (inc - cost) / UNIT - n * coupons, cash + inc - cost, stale


def replay(g, books, src):
    dates, months, tape, pools, cp, issued = src
    sales = []
    errors = []
    before = {}
    for start, end, mo in zip(months[:-1], months[1:], books, strict=True):
        i = dates.index(start)
        j = dates.index(end)
        assert (start, end) == (mo["start"], mo["end"])
        pool = pools[dates[i - 1]]

        def key(k, pool=pool):
            c, r = pool[k]
            return {"P": r, "D": c + 10 * r, "B": c}[g], k

        choose = sorted(
            [k for k, (c, _) in pool.items() if g != "P" or c <= 130000], key=key
        )[:20]
        assert list(mo["status"]) == choose, (start, g, choose, mo["status"])
        base = {}
        for k in choose:
            if (k, start) not in tape:
                continue
            c = pool[k][0]
            ask = tape[k, start][1]
            cap = c * 6 // 5
            if ask > cap or (start >= "2022-08-01" and ask >= (6 * c + 2) // 5):
                continue
            n = (40000 * UNIT // (cap * 10015 * 10)) * 10
            base[k] = (n, 50000 * UNIT - n * ask * 10015)
        assert set(base) == set(mo["base"])
        for k, (n, cash) in base.items():
            assert n == mo["base"][k][0] and abs(cash / UNIT - mo["base"][k][1]) < 1e-6
        for mode, fee, lag in [("trades", 15, 0), ("double", 30, 0), ("late", 15, 1)]:
            expect = {(r["code"], r["day"]): r for r in mo[mode]}
            for k, (n, cash) in base.items():
                free = i + 1
                for h in range(i + 1, j):
                    s, d = dates[h - 1], dates[h]
                    if h < free or (k, s) not in tape or tape[k, s][2] < issued[k]:
                        continue
                    r = expect.pop((k, d))
                    if (k, d) not in tape:
                        assert r["action"] == "nosale"
                        continue
                    if mode == "trades":
                        before[k, d] = (cash, j)
                    o, c, _v = tape[k, d]
                    flag, pnl, cash, stale = sell(
                        k, d, o, c, n, cash, tape[k, s][1], j, dates, tape, cp, fee, lag
                    )
                    assert flag == r["action"] and stale == r.get("stale", False)
                    errors.append(abs(pnl - r["pnl"]))
                    if flag == "floor":
                        continue
                    if mode == "trades":
                        assert (
                            r["vol"] == tape[k, s][2]
                            and r["n"] == n
                            and round(1000 * r["sell"]) == o
                        )
                        sales.append(r)
                    if flag != "rebuy":
                        break
                    free = h + 1 + lag
            assert not expect
    assert max(errors) < 1e-6
    return sales, before, max(errors)


def compare_vendor(events, src):
    qq = {
        (k, d): (float(a), float(b), round(float(v) * 10))
        for k, sets in read(HERE / "vendor.json.gz").items()
        for rec in sets
        for d, a, b, h, l, v in rec["rows"]
    }
    tape = src[2]
    totals = Counter()
    mismatch = []
    orders = {
        (r["code"], r["day"]): r
        for months in events.values()
        for mo in months
        for r in mo["trades"]
    }
    for (k, d), r in orders.items():
        totals["attempts"] += 1
        pre = qq.get((k, r["signal"]))
        day = qq.get((k, d))
        if pre:
            totals["signal"] += 1
            totals["within5"] += int(abs(pre[2] - r["vol"]) <= 5)
            totals["cross"] += int(pre[2] < r["issued"])
        if (k, d) in tape:
            totals["priced"] += 1
            if day:
                totals["sellDay"] += 1
                if tuple(round(x * 1000) for x in day[:2]) != tape[k, d][:2]:
                    mismatch.append((k, d))
    return {"totals": totals, "diff": mismatch}


def audit():
    src = source()
    books = read(HERE / "events.json.gz")
    stats = read(HERE / "results.json")
    out = {}
    for k, ms in books.items():
        sales, _before, error = replay(k, ms, src)
        months = np.array([sum(r["pnl"] for r in z["trades"]) for z in ms])
        u = months - months.mean()
        var = u @ u + sum((2 - h / 2) * (u[h:] @ u[:-h]) for h in range(1, 4))
        assert abs(months.sum() / np.sqrt(var) - stats[k]["t"]) < 1e-8
        marked = [r for r in sales if r["stale"]]
        years = {}
        for y in sorted({r["day"][:4] for r in sales}):
            sub = [r for r in sales if r["day"].startswith(y)]
            sums = Counter()
            for r in sub:
                sums[r["day"]] += r["pnl"]
            years[y] = [len(sub), sum(sums.values()), sum(sorted(sums.values())[:-5])]
        out[k] = {
            "n": len(sales),
            "error": error,
            "stale": len(marked),
            "stalePnl": sum(r["pnl"] for r in marked),
            "years": years,
        }
        print(k, len(sales), error, flush=True)
    if (HERE / "vendor.json.gz").exists():
        out["vendor"] = compare_vendor(books, src)
    (HERE / "audit.json").write_text(json.dumps(out, indent=2, allow_nan=False) + "\n")


if __name__ == "__main__":
    audit()
