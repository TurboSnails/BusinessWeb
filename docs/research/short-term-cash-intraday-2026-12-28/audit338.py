"""Reconstruct daily orders with independent decimal pricing and settlement arithmetic."""

import csv
import gzip
import json
from collections import Counter, defaultdict
from datetime import date
from decimal import ROUND_HALF_UP, Decimal
from pathlib import Path

HERE = Path(__file__).resolve().parent
CLOCK = HERE.parent / "short-term-repo-clock-2026-12-26"


def source(p):
    return json.loads(gzip.decompress(p.read_bytes()))


def read(p):
    with gzip.open(p, "rt") as f:
        yield from csv.DictReader(f)


def collect(lines):
    d = defaultdict(dict)
    for stamp, *row in lines:
        day, hm = stamp.split()
        d[day][hm[:5]] = list(map(Decimal, row[:4]))
    return d


def cents(x):
    return int((x * 100).quantize(Decimal(1), rounding=ROUND_HALF_UP))


def interest(rate, span):
    return cents(1000 * rate * span / 365) - 100


TICK = Decimal("0.001")


def evaluate(rule, p, h, repo, span, in_cost=1, out_cost=1):
    base = interest(repo["14:00"][0], span)
    if rule[-2] == "B":
        price = p - 5 * TICK
        if h["11:30"][3] >= price:
            return (0, 0, 0, base, 0, False)
    else:
        price = p + in_cost * TICK
    target = False
    if rule.endswith("X"):
        exit_price = h["14:00"][0] - out_cost * TICK
        result = interest(repo["15:00"][0], span)
    else:
        target = h["14:00"][2] > price + 5 * TICK
        exit_price = price + 5 * TICK if target else h["15:00"][0] - out_cost * TICK
        result = interest(repo["16:00"][0], span)
    diff = cents(1000 * (exit_price - price))
    return (
        int(price * 1000),
        int(exit_price * 1000),
        diff,
        result,
        diff + result - base,
        target,
    )


def main():
    data = source(HERE / "quotes.json.gz")
    rates = collect(source(CLOCK / "bars.json.gz")["H60"]["rows"])
    calendars = sorted(
        r[0]
        for r in source(CLOCK.parent / "short-term-repo-2026-12-25" / "rates.json.gz")[
            "em_H1"
        ]["rows"]
    )
    hour = {}
    daily = {}
    quality = defaultdict(Counter)
    details = defaultdict(Counter)
    for c in ["511990", "511880"]:
        hour[c] = collect(data[c + "_60"]["rows"])
        for name in ["240", "qq"]:
            daily[c, name] = {
                d: list(map(Decimal, r[:4]))
                for k, v in data.items()
                if k.startswith(c + "_" + name)
                for d, *r in v["rows"]
            }
    free = defaultdict(lambda: 11000000)
    due = defaultdict(Counter)
    journal = []
    for row in read(HERE / "ledger.csv.gz"):
        if row["mode"] != "base":
            continue
        k = row["rule"]
        d = row["day"]
        c = k[:6]
        h = hour[c][d]
        idx = calendars.index(d)
        u, w = calendars[idx + 1 : idx + 3]
        days = (date.fromisoformat(w) - date.fromisoformat(u)).days
        assert (u, w, days) == (row["usable"], row["withdraw"], int(row["span"]))
        a = daily[c, "240"][d]
        b = daily[c, "qq"][d]
        agg = [
            h["10:30"][0],
            h["15:00"][1],
            max(g[2] for g in h.values()),
            min(g[3] for g in h.values()),
        ]
        if k.endswith("AX"):
            for label, left, right in [
                ("daily", a, b),
                ("sina", a, agg),
                ("qq", b, agg),
            ]:
                for field, x, y in zip("OCHL", left, right, strict=True):
                    quality[c][label + field] += int(x != y)
            for v in [a, b]:
                quality[c]["outside"] += int(
                    any(
                        not v[3] <= x <= v[2]
                        for x in [
                            agg[0],
                            h["11:30"][3],
                            h["14:00"][0],
                            h["14:00"][2],
                            h["15:00"][0],
                        ]
                    )
                )
        values = evaluate(k, agg[0], h, rates[d], days)
        assert values == tuple(
            int(row[f]) for f in ["buy", "sell", "etf", "repo", "net"]
        ) + (row["target"] == "True",)
        assert int(row["control"]) == interest(rates[d]["14:00"][0], days)
        t = details[k]
        t["days"] += 1
        for j in list(due[k]):
            if j <= d:
                free[k] += due[k].pop(j)
        assert free[k] >= 100 * values[0]
        free[k] += values[2] - 10000100
        assert free[k] == int(float(row["free"])) and free[k] >= 0
        due[k][u] += 10000000
        due[k][w] += values[3] + 100
        info = {"day": d, "rule": k}
        for label, p, i, o in [
            ("sina", a[0], 1, 1),
            ("qq", b[0], 1, 1),
            ("auction", agg[0], 0, 1),
            ("zero", agg[0], 0, 0),
        ]:
            v = evaluate(k, p, h, rates[d], days, i, o)
            t[label] += v[4]
            info[label] = v[4]
            t[label + "N"] += int(v[0] > 0)
        journal.append(info)
        t["base"] += values[4]
        if values[0]:
            t["target" if values[-1] else "nonTarget"] += values[2]
    stats = json.loads((HERE / "results.json").read_text())
    for k, t in details.items():
        assert t["days"] == 988 and t["base"] == round(
            stats[k]["checks"]["base"]["gain"] * 100
        )
        assert free[k] + sum(due[k].values()) == round(stats[k]["cash"]["final"] * 100)
        print(
            k,
            t["base"],
            t["auction"],
            t["zero"],
            t["sina"],
            t["qq"],
            t["target"],
            t["nonTarget"],
        )
    print(dict(quality))
    with (HERE / "paths.csv").open("w") as f:
        w = csv.DictWriter(f, fieldnames=list(journal[0]), lineterminator="\n")
        w.writeheader()
        w.writerows(journal)
    (HERE / "audit.json").write_text(
        json.dumps({"quality": quality, "details": details}, indent=2) + "\n"
    )


if __name__ == "__main__":
    main()
