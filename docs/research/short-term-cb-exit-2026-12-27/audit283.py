"""Recreate PA by date, using integer mills and 1/10,000 mill cash units."""

import functools
import operator
import re
from collections import Counter

import numpy as np
import pandas as pd

from exit283 import HERE, L282, m


def audit():
    o = m.read(m.SNAP)
    nt = m.read(m.NOTICE)["data"]
    days = sorted(
        set(
            functools.reduce(
                operator.iadd,
                [m.read(m.OLD / x) for x in ("calendar.json", "later_calendar.json")],
                [],
            )
        )
    )
    dates = pd.Index(days)
    first = (
        pd.Series(days, index=dates.str[:7])
        .groupby(level=0)
        .first()
        .loc["2018-02":"2023-10"]
        .tolist()
    )
    src = {}
    for f in [
        m.OLD / "quotes.json.gz",
        m.OLD / "later_quotes.json.gz",
        HERE.parent / "short-term-cb-decisions-2026-12-25/quotes.json.gz",
    ]:
        for k, rs in m.read(f).items():
            for d, a, b, v in rs:
                if first[0] <= d <= first[-1] and min(a, b, v) > 0:
                    src[d, k] = round(1000 * a), round(1000 * b)
    t = {
        r["SECURITY_CODE"]: r
        for r in o["cb_list"]
        if r["LISTING_DATE"] and not r["SECURITY_CODE"].startswith("404")
    }

    def decode(z):
        return pd.Series(z, dtype=float).cumsum().to_numpy()

    coords = {
        k: np.array(o["dates"])[np.cumsum(z["d"], dtype=int)]
        for k, z in o["cb_daily_cols"].items()
        if k in t
    }

    def frame(f):
        return pd.DataFrame(
            {
                k: pd.Series(decode(o["cb_daily_cols"][k][f]), index=ix)
                for k, ix in coords.items()
            }
        ).reindex(days)

    c = frame("c")
    r = frame("r")
    for k in c:
        c.loc[c.index < t[k]["LISTING_DATE"][:10], k] = np.nan
    stale = c.ffill().diff().abs().rolling(5).sum() == 0
    s = pd.read_csv(L282 / "events.csv.gz", usecols=["leg", "code", "day"], dtype=str)
    sig = set(zip(s.day[s.leg == "C"], s.code[s.leg == "C"]))
    books = m.read(HERE / "books.json.gz")["P"]
    trades = [x for y in m.read(HERE / "events.json.gz")["PA"] for x in y["trades"]]
    expect = {(x["day"], x["code"]): x for x in trades}
    assert len(expect) == len(trades)
    done = {}
    for start, end, book in zip(first, first[1:], books):
        i = days.index(start)
        d = days[i - 1]
        lim = str((pd.Timestamp(d) + pd.offsets.BDay(13)).date())
        choose = (
            r.loc[d]
            .where(
                (c.loc[d] <= 130000)
                & (c.loc[d] > 0)
                & ~stale.loc[d]
                & (r.loc[d] > -10000)
            )
            .dropna()
            .sort_index()
            .sort_values(kind="stable")
        )
        selected = []
        cash = {}
        qty = {}
        for k in choose.index:
            a, b = (nt.get(k) or [None, None])[:2]
            term = len(
                re.findall(
                    r"\d+(?:\.\d+)?\s*[%％]", t[k]["INTEREST_RATE_EXPLAIN"] or ""
                )
            )
            if a and b and a <= d and b <= lim:
                continue
            if (
                term >= 3
                and t[k]["VALUE_DATE"]
                and pd.Timestamp(t[k]["VALUE_DATE"]) + pd.DateOffset(years=term)
                <= pd.Timestamp(lim)
            ):
                continue
            selected.append(k)
            if len(selected) == 20:
                break
        assert selected == list(book["status"])
        for k in selected:
            if (start, k) not in src:
                continue
            px = src[start, k][1]
            ref = int(c.loc[d, k])
            cap = ref * 6 // 5
            if px > cap or (start >= "2022-08-01" and px >= (ref * 6 + 2) // 5):
                continue
            n = 40000 * 10**7 // (10015 * cap * 10) * 10
            qty[k] = n
            cash[k] = 50000 * 10**7 - px * n * 10015
        assert qty == {k: v[0] for k, v in book["base"].items()}
        for h in range(i + 1, days.index(end)):
            d = days[h]
            for k, n in list(qty.items()):
                if (d, k) not in sig:
                    continue
                a, b = src[d, k]
                ref = src[days[h - 1], k][1]
                assert d < "2022-08-01" or a > (ref * 4 + 2) // 5
                inc = n * a * 9985
                cost = n * b * 10015
                if cost > cash[k] + inc or (
                    d >= "2022-08-01" and b >= (ref * 6 + 2) // 5
                ):
                    cost = n * src[end, k][1] * 9985
                    del qty[k]
                cash[k] += inc - cost
                x = expect[d, k]
                assert (n, a, b) == (
                    x["n"],
                    round(1000 * x["sell"]),
                    round(1000 * x["close"]),
                )
                done[d, k] = (inc - cost) / 1e7
    assert done.keys() == expect.keys()
    error = max(abs(v - expect[k]["pnl"]) for k, v in done.items())
    assert error < 1e-6
    results = {"months": len(books), "trades": len(done), "error": error}
    for key, begin in [("all", "2018-02"), ("new", "2022-08-01")]:
        rows = [x for x in trades if x["day"] >= begin]
        bond = Counter()
        day = Counter()
        for x in rows:
            bond[x["code"]] += x["pnl"]
            day[x["day"]] += x["pnl"]
        top = max(bond, key=lambda k: abs(bond[k]))
        money = sum(bond.values())
        vector = np.array(
            [
                sum(v for d, v in day.items() if d[:7] == month)
                for month in pd.period_range(begin[:7], "2023-09", freq="M").astype(str)
            ]
        )
        centered = vector - vector.mean()
        se = np.sqrt(
            centered @ centered
            + 2 * sum((1 - l / 4) * (centered[:-l] @ centered[l:]) for l in (1, 2, 3))
        )
        results[key] = {
            "total": money,
            "top": top,
            "ex_top": money - bond[top],
            "best_day": day.most_common(1)[0],
            "ex_day": money - max(day.values()),
            "nmonth": len(vector),
            "hac3": money / se,
            "slip": money / sum(x["n"] * x["sell"] * 0.9985 for x in rows),
            "positive": sum(v > 0 for v in day.values()),
        }
    print(results)
    m.write(HERE / "audit.json", results)


if __name__ == "__main__":
    audit()
