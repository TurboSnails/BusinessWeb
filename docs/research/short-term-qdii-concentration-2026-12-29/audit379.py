"""Second-source replay, independent window sets and compounded accounts."""

import gzip
import json
from decimal import ROUND_HALF_UP
from decimal import Decimal as D
from math import fsum, isclose, prod
from pathlib import Path
from statistics import mean

HERE = Path(__file__).resolve().parent
ORIG = HERE.with_name("short-term-twins-2026-12-25")
PREV = HERE.with_name("short-term-qdii-stale-2026-12-29")


def read(p, key):
    return json.loads(gzip.decompress((p / (key + ".json.gz")).read_bytes()))


def eq(a, b):
    assert isclose(a, b, abs_tol=1e-9, rel_tol=1e-11), (a, b)


def replay(days, quotes, nav, closed, events):
    pay = []
    gross = []
    sets = []
    flags = []
    starts = [[] for _ in range(6)]
    busy = [-1] * 6
    for i, row in enumerate(events, 4):
        assert days[i] == row["date"] and days[i + 1] == row["entry"]
        ref = days[i - 3]
        flag = quotes[ref] * 100 >= 103 * D(str(nav[ref]))
        assert flag == row["high"] and ref == row["source"]
        flags.append(flag)
        a = i + 1
        b = a + 5

        def limit(j, k):
            return (quotes[days[j - 1]] * D(k)).quantize(
                D(".001"), rounding=ROUND_HALF_UP
            )

        if days[a] in closed or quotes[days[a]] >= limit(a, "1.1"):
            assert row["status"] == "cash"
            pay.append(0.0)
            gross.append(0.0)
        else:
            while days[b] in closed or quotes[days[b]] <= limit(b, "0.9"):
                b += 1
            assert b - a <= 25 and row["status"] == "sold" and days[b] == row["exit"]
            move = quotes[days[b]] / quotes[days[a]]
            pay.append(float(100 - 100 * move * 999 / 1001))
            gross.append(float(100 - 100 * move))
            k = (i - 4) % 6
            if i >= busy[k]:
                busy[k] = b
                starts[k].append(i - 4)
        eq(pay[-1], row["gain"])
        eq(gross[-1], row["free"])
        sets.append(set(days[a + 1 : b + 1]))
    return flags, pay, gross, sets, starts


def windows(days, flags, pay, gross, sets, starts, check, width):
    high = {i for i, v in enumerate(flags) if v}
    low = set(range(len(pay))) - high
    curve = check["curve"]
    assert len(curve) == len(days) - 6 - width + 1
    for j, r in enumerate(curve, 6):
        cut = set(days[j : j + width])
        assert min(cut) == r["start"] and max(cut) == r["end"]
        drop = {i for i, s in enumerate(sets) if not cut.isdisjoint(s)}
        a = high - drop
        b = low - drop
        assert len(a) == r["n"]
        gain = fsum(pay[i] for i in a) / len(a)
        eq(gain, r["gain"])
        eq(fsum(gross[i] for i in a) / len(a), r["free"])
        eq(gain - fsum(pay[i] for i in b) / len(b), r["diff"])
        if r == check["minima"]["gain"]:
            for phase, ids in zip(check["phases"], starts, strict=True):
                for name, skip in [("rule", high), ("base", set())]:
                    eq(
                        phase[name],
                        100
                        * (
                            prod(1 - pay[i] / 100 for i in ids if i not in skip | drop)
                            - 1
                        ),
                    )
    for k, r in check["minima"].items():
        assert min(curve, key=lambda v: v[k]) == r
    return len(curve)


def run():
    days = [
        r[0] for r in read(ORIG, "prices")["510300"]["rows"] if r[0] >= "2022-05-31"
    ]
    tests = json.loads((HERE / "results.json").read_text())
    data = read(PREV, "events") | read(HERE, "events")
    report = {}
    for root, codes in [(ORIG, ["513520", "513000"]), (HERE, ["513880", "159866"])]:
        main = read(root, "prices")
        mirror = read(root, "mirror")
        ev = read(root, "evidence")
        for c in codes:
            q = {d: D(r[1]) for d, r in mirror[c]["rows"].items()}
            count = 0
            for d, _, p, *_rest in main[c]["rows"]:
                if d >= days[0]:
                    assert q[d] == D(p)
                    count += 1
            assert count == len(days)
            if root == HERE:
                for row in main[c]["sina"]:
                    assert q[row[0]] == D(row[2])
                    assert float(mirror[c]["rows"][row[0]][2]) > 0
            out = replay(
                days,
                q,
                ev[c]["nav"],
                {"2026-10-08"} if c == "513520" else set(),
                data[c],
            )
            s = tests["funds"][c]
            n = sum(windows(days, *out, v, int(w)) for w, v in s["stress"].items())
            group = [
                i
                for i, t in enumerate(data[c])
                if t["high"]
                and all(data[k][i].get("late") == 0 for k in tests["funds"])
            ]
            eq(mean(out[2][i] for i in group), s["peers"]["own"])
            eq(
                mean(
                    data[k][i]["free"] for i in group for k in tests["funds"] if k != c
                ),
                s["peers"]["other"],
            )
            report[c] = {
                "closes": count,
                "signals": sum(out[0]),
                "trades": len(out[0]),
                "windows": n,
                "accountPairs": 12,
                "matched": len(group),
            }
    (HERE / "audit.json").write_text(json.dumps(report, indent=2) + "\n")
    print(report)


if __name__ == "__main__":
    run()
