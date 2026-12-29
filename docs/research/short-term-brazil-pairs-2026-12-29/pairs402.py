"""L-402. Read the locally regenerated L-398 panel. Returns are fractions."""

import csv
import gzip
import io
import json
import math
import sys
from collections import Counter, defaultdict
from pathlib import Path
from statistics import fmean, median
from typing import NamedTuple

HERE = Path(__file__).resolve().parent


class Bar(NamedTuple):
    sid: str
    op: int
    hi: int
    lo: int
    close: int
    amount: int


def load(root):
    days = (root / "calendar.txt").read_text().splitlines()
    book = defaultdict(dict)
    pair = defaultdict(dict)
    seen = 0
    with (root / "market.csv").open() as f:
        for r in csv.DictReader(f):
            seen += 1
            day, sid = r["day"], r["security"]
            code, isin = sid.split(".")
            if (r["kind"], code[4:]) not in [("ON", "3"), ("PN", "4")] or isin[
                :6
            ] != "BR" + code[:4]:
                continue
            assert (day, sid) not in book[code[:4]]
            line = Bar(sid, *(int(r[k]) for k in ("op", "hi", "lo", "last", "amt")))
            book[code[:4]][day, sid] = line
            bucket = pair[code[:4]].setdefault(day, [[], []])
            bucket[int(code[-1]) - 3].append(line)
    assert seen == 599938 and len(days) == 1943 and sorted(set(days)) == days
    return days, book, pair


def outcome(b):
    if not b or b.hi == b.lo:
        return 0, 0.0, 0.0, 0.0, 0.0, 0.0

    def net(bp):
        return (b.close * (10000 - bp)) / (b.op * (10000 + bp)) - 1

    ok = b.lo < b.op < b.hi
    return 1, net(0), net(15), net(30), net(0) if ok else 0.0, net(15) if ok else 0.0


def signal(hist):
    a, b = hist[-1]
    if a.hi == a.lo or b.hi == b.lo:
        return None
    x = a.close * b.op - b.close * a.op
    if 100 * abs(x) < a.op * b.op:
        return None
    amounts = [median(v[j].amount for v in hist[:-1]) for j in (0, 1)]
    if min(amounts) < 100_000_000 or amounts[0] == amounts[1]:
        return None
    pick = 0 if x < 0 else 1
    rule = "E1" if amounts[pick] < amounts[1 - pick] else "E2"
    return rule, pick, abs(x) / (a.op * b.op)


def evaluate(pick, ref, day1, day2):
    filled, gross, net, double, _, edge = outcome(day1[0])
    otherFilled, bench, after, _, edgeRef, _ = outcome(day1[1])
    gap = None
    if (
        day1[0]
        and day1[1]
        and all(5 * abs(y.op - x.close) < x.close for x, y in zip((pick, ref), day1))
    ):
        gap = day1[0].op / pick.close - day1[1].op / ref.close
    return {
        "filled": filled,
        "otherFilled": otherFilled,
        "net": net,
        "gross": gross,
        "bench": bench,
        "diff": net - bench,
        "same": net - after,
        "raw": gross - bench,
        "delay": outcome(day2[0])[2] - outcome(day2[1])[1],
        "double": double - bench,
        "edge": edge - edgeRef,
        "gap": gap,
    }


def generate(days, book, pair):
    eligible = 0
    attempts = []
    for issuer, obs in sorted(pair.items()):
        hist = []
        for i, day in enumerate(days[:-2]):
            group = obs.get(day)
            if not group or any(len(x) != 1 for x in group):
                hist = []
                continue
            both = group[0][0], group[1][0]
            if hist and any(x.sid != y.sid for x, y in zip(hist[-1], both)):
                hist = []
            hist = hist[-20:] + [both]
            if len(hist) < 21:
                continue
            eligible += 1
            s = signal(hist)
            if s is None:
                continue
            rule, pick, gap = s
            legs = (both[pick], both[1 - pick])
            future = [
                [book[issuer].get((d, b.sid)) for b in legs]
                for d in days[i + 1 : i + 3]
            ]
            attempts.append(
                dict(
                    day=day,
                    issuer=issuer,
                    rule=rule,
                    kind=("ON", "PN")[pick],
                    separation=gap,
                    **evaluate(*legs, *future),
                )
            )
    return sorted(attempts, key=lambda x: (x["day"], x["issuer"])), eligible


def moments(xs):
    m = fmean(xs)
    e = [x - m for x in xs]
    var = sum(x * x for x in e) + 2 * sum(
        (1 - i / 21) * sum(x * y for x, y in zip(e[i:], e)) for i in range(1, 21)
    )
    t = sum(xs) / math.sqrt(var)
    return t, math.erfc(t / math.sqrt(2)) / 2


def daily(rows):
    groups = defaultdict(list)
    for x in rows:
        groups[x["day"]].append(x)
    for day, b in sorted(groups.items()):
        d = {
            k: fmean(x[k] for x in b)
            for k in (
                "net",
                "gross",
                "bench",
                "diff",
                "same",
                "raw",
                "delay",
                "double",
                "edge",
                "separation",
            )
        }
        gaps = [x["gap"] for x in b if x["gap"] is not None]
        yield dict(day=day, n=len(b), gap=fmean(gaps) if gaps else None, **d)


def stats(rows):
    if not rows:
        return None
    ds = list(daily(rows))
    agg = {
        k: fmean(x[k] for x in ds)
        for k in (
            "net",
            "gross",
            "bench",
            "diff",
            "same",
            "raw",
            "delay",
            "double",
            "edge",
            "separation",
        )
    }
    gaps = [x["gap"] for x in ds if x["gap"] is not None]
    nav = peak = 1.0
    drawdown = 0.0
    for x in ds:
        nav *= 1 + x["net"]
        peak = max(nav, peak)
        drawdown = min(drawdown, nav / peak - 1)
    return dict(
        n=len(rows),
        days=len(ds),
        fills=sum(x["filled"] for x in rows),
        benchFills=sum(x["otherFilled"] for x in rows),
        win=fmean(x["net"] > 0 for x in ds),
        gap=fmean(gaps) if gaps else None,
        gapDays=len(gaps),
        gapN=sum(x["gap"] is not None for x in rows),
        cumulative=nav - 1,
        drawdown=drawdown,
        **agg,
    )


def report(rows):
    out = {}
    for rule in ("E1", "E2"):
        z = [x for x in rows if x["rule"] == rule]
        counts = Counter(x["issuer"] for x in z)
        top = min(counts, key=lambda x: (-counts[x], x))
        diffs = [x["diff"] for x in daily(z)]
        t, p = moments(diffs)
        r = {
            "main": stats(z),
            "top": top,
            "t": t,
            "p": p,
            "trim": fmean(sorted(diffs)[:-10]),
            "counts": dict(sorted(counts.items())),
        }
        for k, pred in [
            ("ON", lambda x: x["kind"] == "ON"),
            ("PN", lambda x: x["kind"] == "PN"),
            ("pre", lambda x: x["day"] < "2020"),
            ("post", lambda x: x["day"] >= "2020"),
            ("recent", lambda x: x["day"] >= "2022"),
            ("exclude", lambda x, top=top: x["issuer"] != top),
        ]:
            r[k] = stats(list(filter(pred, z)))
        out[rule] = r
    prev = 0
    for i, s in enumerate(sorted(out.values(), key=lambda v: v["p"])):
        prev = min(1, max(prev, s["p"] * (2 - i)))
        s["holm"] = prev
        m = s["main"]
        s["observe"] = bool(
            m["days"] >= 300
            and m["n"] >= 500
            and m["diff"] >= 0.001
            and s["t"] >= 3
            and prev <= 0.05
            and min(
                s[w][metric]
                for w in ["main", "pre", "post"]
                for metric in ["net", "diff"]
            )
            > 0
            and min(
                m["double"],
                m["delay"],
                m["edge"],
                m["cumulative"],
                s["trim"],
                s["exclude"]["diff"],
            )
            > 0
        )
    return out


def main(root):
    attempts, eligible = generate(*load(root))
    data = {"complete": eligible, "rules": report(attempts)}
    (HERE / "results.json").write_text(
        json.dumps(data, indent=2, allow_nan=False) + "\n"
    )
    stream = io.StringIO()
    days = [
        dict(rule=k, **v)
        for k in data["rules"]
        for v in daily([x for x in attempts if x["rule"] == k])
    ]
    writer = csv.DictWriter(stream, fieldnames=list(days[0]), lineterminator="\n")
    writer.writeheader()
    writer.writerows(days)
    (HERE / "daily.csv.gz").write_bytes(
        gzip.compress(stream.getvalue().encode(), mtime=0)
    )


if __name__ == "__main__":
    main(Path(sys.argv[1]))
