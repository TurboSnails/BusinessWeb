"""Reconstruct the holidays, paired returns and order cash flows without study349."""

import csv
import gzip
import json
from datetime import date, timedelta
from math import isclose
from pathlib import Path
from statistics import mean, median

from dateutil.easter import easter

HERE = Path(__file__).resolve().parent
SRC = HERE.parent / "short-term-option-week-2026-12-28"
CAL = HERE.parent / "short-term-bond-end-2026-12-25/data/calendar.json.gz"
ONE = timedelta(1)


def regular(y):
    def observed(m, d):
        a = date(y, m, d)
        return a + timedelta({5: -1, 6: 1}.get(a.weekday(), 0))

    def nth(m, d, wd):
        a = date(y, m, d)
        return a + timedelta((wd - a.weekday()) % 7)

    days = [
        nth(1, 15, 0),
        nth(2, 15, 0),
        easter(y) - timedelta(2),
        nth(5, 25, 0),
        observed(7, 4),
        nth(9, 1, 0),
        nth(11, 22, 3),
        observed(12, 25),
    ]
    if y >= 2022:
        days.append(observed(6, 19))
    if observed(1, 1).year == y:
        days.append(observed(1, 1))
    return set(days)


def read(p):
    return json.loads(gzip.decompress(p.read_bytes()))


def calendar(days):
    holidays = set().union(*(regular(y) for y in range(2002, 2027)))
    assert holidays.isdisjoint(days)
    events = sorted(d for d in holidays if date(2002, 2, 1) <= d < date(2026, 11, 1))
    rows = list(csv.DictReader((HERE / "calendar.csv").read_text().splitlines()))
    assert [d.isoformat() for d in events] == [r["holiday"] for r in rows]
    market = set(days)

    def skip(t):
        return (t.month, t.day) in {(12, 24), (7, 3)} and t != date(2002, 7, 3)

    def neighbor(d, sign):
        while d not in market:
            d += timedelta(sign)
        return d

    def ref(d, sign):
        for weeks in range(1, 6):
            t = d + timedelta(weeks=sign * weeks)
            if t not in market or skip(t):
                continue
            left = neighbor(t - ONE, -1)
            right = neighbor(t + ONE, 1)
            if (t - left).days != (3 if t.weekday() == 0 else 1):
                continue
            if not any(left < h < right for h in holidays):
                return t
        raise AssertionError(d)

    for h, r in zip(events, rows, strict=True):
        d = neighbor(h, -1)
        assert (r["early"] == "True") == skip(d), d
        assert [r[k] for k in ("entry", "exit", "reopen", "prior", "later")] == [
            str(t)
            for t in [neighbor(d - ONE, -1), d, neighbor(h, 1), ref(d, -1), ref(d, 1)]
        ], r
    return rows


def check(symbol, d, days, rows, calc):
    q = d["rows"]
    idx = {str(t): i for i, t in enumerate(days)}
    div = d["div"]

    def rate(j, fee=0, adj=False, opening=False):
        start = q[j][0] if opening else q[j - 1][5 if adj else 1]
        end = q[j][5 if adj else 1]
        dividend = 0 if adj or opening else div.get(str(days[j]), 0)
        return (end - start + dividend - fee * (start + end)) / (start * (1 + fee))

    cash = 100000.0
    waiting = []
    fac = 1.0
    diffs = []
    adj = []
    balances = []
    gross = []
    for r, c in zip(rows, calc, strict=True):
        i, a, b = [idx[r[k]] for k in ("exit", "prior", "later")]
        assert all(r[k] == c[k] for k in r)
        net = rate(i, 0.0005)
        delta = net - mean([rate(a), rate(b)])
        diffs.append(delta)
        adj.append(rate(i, 0.0005, True) - mean([rate(a, adj=True), rate(b, adj=True)]))
        gross.append(rate(i))
        vol = q[i][4] / median([bar[4] for bar in q[i - 20 : i]])
        late = rate(i, 0.0005, opening=True) - mean(
            [rate(k, opening=True) for k in (a, b)]
        )
        for name, v in [
            ("diff", delta),
            ("net", net),
            ("volumeRatio", vol),
            ("late", late),
        ]:
            assert isclose(float(c[name]), v, abs_tol=1e-12)
        cash += sum(v for when, v in waiting if when <= days[i - 1])
        waiting = [(t, v) for t, v in waiting if t > days[i - 1]]
        multiple = 2 if symbol == "IWM" and days[i - 1] < date(2005, 6, 9) else 1
        price = q[i - 1][1] * multiple
        limit = q[i - 2][1] * multiple * 1.05
        count = int(cash / (1.0005 * limit)) if price <= limit else 0
        assert count == int(c["qty"])
        cash -= count * price * 1.0005
        assert cash >= 0
        waiting.extend(
            [
                (days[i + 2], q[i][1] * count * multiple * 0.9995),
                (
                    days[i] + timedelta(days=60),
                    div.get(r["exit"], 0) * count * multiple,
                ),
            ]
        )
        wealth = cash + sum(v for _, v in waiting)
        fac *= 1 + net
        balances.append(wealth - float(c["wealth"]))
        assert abs(balances[-1]) < 0.01 and abs(fac - float(c["nav"])) < 1e-9
    yr = {r["exit"][:4] for r in rows}
    omit = {
        y: mean(v for r, v in zip(rows, diffs, strict=True) if r["exit"][:4] != y)
        for y in sorted(yr)
    }
    # Solve for the one-way fee on traded value, exempting cash distributions.
    ref = mean(float(r["ref"]) for r in calc)
    base = mean(q[idx[r["exit"]]][1] / q[idx[r["entry"]]][1] for r in rows)
    by_year = {
        yr: int(
            sum(v > 0 for v, r in zip(diffs, rows, strict=True) if r["exit"][:4] == yr)
        )
        for yr in sorted(yr)
    }
    regular_index = [i for i, r in enumerate(rows) if r["early"] == "False"]
    no_dist = [
        i
        for i, r in enumerate(rows)
        if not any(div.get(r[k], 0) for k in ("exit", "prior", "later"))
    ]
    return {
        "positiveByYear": by_year,
        "feeBreakEven": (mean(gross) - ref) / (1 + ref + base) * 1e4,
        "fullAdjusted": mean(adj[i] for i in regular_index),
        "cleanCount": len(no_dist),
        "cleanDiff": mean(diffs[i] for i in no_dist),
        "n": len(rows),
        "maxAccountError": max(map(abs, balances)),
        "diff": mean(diffs),
        "adjusted": mean(adj),
        "peakAdjustedError": max(abs(x - y) for x, y in zip(adj, diffs, strict=True)),
        "omitYear": omit,
    }


def main():
    days = [date.fromisoformat(s) for s in read(CAL)["days"]["XNYS"]]
    rows = calendar(days)
    data = read(SRC / "funds.json.gz")
    with gzip.open(HERE / "trades.csv.gz", "rt") as f:
        allrows = list(csv.DictReader(f))
    out = {}
    for k, d in data.items():
        a = check(k, d, days, rows, [r for r in allrows if r["fund"] == k])
        out[k] = a
        print(k, a["n"], a["diff"], a["adjusted"], a["maxAccountError"])
    (HERE / "audit.json").write_text(json.dumps(out, indent=2) + "\n")


if __name__ == "__main__":
    main()
