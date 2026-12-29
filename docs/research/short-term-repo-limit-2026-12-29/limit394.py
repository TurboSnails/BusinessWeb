"""L-394. Rates are thousandths of a percentage point. Money is in cents."""

import csv
import gzip
import io
import json
from datetime import date
from decimal import Decimal
from math import erfc, sqrt
from pathlib import Path

ROOT = Path(__file__).resolve().parent
SOURCE = ROOT.parent / "short-term-repo-clock-2026-12-26"


def net(rate, days):
    assert rate >= 0 and days > 0
    return (rate * days * 100_000 + 182_500) // 365_000 - 100


def execute(days, limit, high, immediate, late, cancel_high):
    # Lower rates cannot fill the sell order. A touch alone may leave a queue.
    crossed = high > limit
    early = net(immediate, days)
    fallback = net(late, days)
    fill = net(limit, days)
    earned = fill if crossed else fallback
    diff = earned - early
    return {
        "span": days,
        "limit": limit,
        "high": high,
        "immediate": immediate,
        "late": late,
        "crossed": crossed,
        "earned": earned,
        "early": early,
        "fallback": fallback,
        "diff": diff,
        "vsLate": earned - fallback,
        "touch": (fill if high >= limit else fallback) - early,
        "cancel": (
            min(fill, fallback) if not crossed and cancel_high >= limit else earned
        )
        - early,
        "idle": (fill if crossed else 0) - early,
        "slip": (fill if crossed else net(max(late - 50, 0), days)) - early,
    }


def rates(raw):
    idx = {}
    for stamp, o, c, h, low, volume in raw["rows"]:
        day, tm = stamp.split()
        assert tm.endswith(":00")
        tm = tm[:5]
        if tm < "11:30":
            continue
        bars = idx.setdefault(day, {})
        assert tm not in bars
        values = [Decimal(x) * 1000 for x in (o, c, h, low)]
        assert all(v == int(v) for v in values)
        bars[tm] = tuple(map(int, values))
    return idx


def read():
    with gzip.open(SOURCE / "bars.json.gz") as inp:
        bars = {
            k: rates(v) for k, v in json.load(inp).items() if k.endswith(("60", "5"))
        }
    with gzip.open(SOURCE / "panel.csv.gz", "rt") as inp:
        days = [d for d in csv.DictReader(inp) if d["valid"] == "True"]
    assert len(days) == 988 and sorted({d["day"] for d in days}) == [
        d["day"] for d in days
    ]
    for m in "HS":
        for d in days:
            day = d["day"]
            span = (
                date.fromisoformat(d["withdraw"]) - date.fromisoformat(d["usable"])
            ).days
            assert span == int(d["span"]) and day < d["usable"] < d["withdraw"]
            h = bars[m + "60"][day]
            limit = h["11:30"][1]
            early, late = h["14:00"][0], h["16:00"][0]
            assert (limit, early, late) == tuple(
                int(d[m + k]) for k in ("1130", "13", "15")
            )
            assert limit % 5 == 0
            row = execute(span, limit, h["14:00"][2], early, late, h["15:00"][2])
            delay = None
            if d["both5"] == "True":
                f = bars[m + "5"][day]
                # Bar timestamp is the right endpoint. Exclude the first five minutes.
                eligible = [v[2] for tm, v in f.items() if "13:05" < tm <= "14:00"]
                assert len(eligible) == 11
                assert f["13:10"][0] == Decimal(d[m + "13_d5"]) and f["15:10"][
                    0
                ] == Decimal(d[m + "15_d5"])
                delay = execute(
                    span,
                    limit,
                    max(eligible),
                    f["13:10"][0],
                    f["15:10"][0],
                    h["15:00"][2],
                )["diff"]
            yield dict(
                market=m, day=day, **row, delay=delay, aligned=d["ok5"] == "True"
            )


def stats(rows, key="diff"):
    total = sum(x[key] for x in rows)
    span = sum(x["span"] for x in rows)
    return {
        "n": len(rows),
        "span": span,
        "cents": total,
        "bp": 0.365 * total / span,
        "mean": total / len(rows),
    }


def hac(xs):
    n = len(xs)
    mean = sum(xs) / n
    e = [x - mean for x in xs]
    var = sum(x * x for x in e)
    for lag in range(1, 21):
        var += 2 * (1 - lag / 21) * sum(a * b for a, b in zip(e[lag:], e))
    t = mean * n / sqrt(var)
    return t, erfc(t / sqrt(2)) / 2


def summarize(rows):
    t, p = hac([r["diff"] for r in rows])
    out = {"main": stats(rows), "t": t, "p": p}
    for key in (
        "early",
        "earned",
        "fallback",
        "vsLate",
        "touch",
        "cancel",
        "idle",
        "slip",
    ):
        out[key] = stats(rows, key)
    for key, predicate in {
        "cross": lambda r: r["crossed"],
        "miss": lambda r: not r["crossed"],
        "pre": lambda r: r["day"] < "2025",
        "post": lambda r: r["day"] >= "2025",
        "recent": lambda r: r["day"] >= "2026",
        "holiday": lambda r: r["span"] > 3,
        "normal": lambda r: r["span"] <= 3,
    }.items():
        out[key] = stats(list(filter(predicate, rows)))
    out["trim"] = stats(sorted(rows, key=lambda x: x["diff"])[:-10])
    for key, mask in [
        ("delay", lambda r: r["delay"] is not None),
        ("aligned", lambda r: r["aligned"]),
    ]:
        subset = list(filter(mask, rows))
        out[key] = stats(subset, "delay") if subset else None
        if subset:
            out[key + "Base"] = stats(subset)
    worst = min(rows, key=lambda x: x["diff"])
    out["worst"] = worst
    return out


def main():
    rows = list(read())
    buf = io.StringIO()
    w = csv.DictWriter(buf, fieldnames=rows[0], lineterminator="\n")
    w.writeheader()
    w.writerows(rows)
    (ROOT / "orders.csv.gz").write_bytes(
        gzip.compress(buf.getvalue().encode(), mtime=0)
    )
    results = {m: summarize([r for r in rows if r["market"] == m]) for m in "HS"}
    prev = 0
    for i, v in enumerate(sorted(results.values(), key=lambda x: x["p"])):
        prev = min(1, max(prev, (2 - i) * v["p"]))
        v["holm"] = prev
        v["observe"] = (
            v["main"]["n"] >= 750
            and v["main"]["bp"] >= 5
            and v["t"] >= 3
            and prev <= 0.05
            and all(
                v[k]["bp"] > 0
                for k in ("pre", "post", "recent", "trim", "cancel", "slip", "delay")
            )
        )
    (ROOT / "results.json").write_text(
        json.dumps(results, indent=2, allow_nan=False) + "\n"
    )


if __name__ == "__main__":
    main()
