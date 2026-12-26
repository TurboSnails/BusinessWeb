"""Independent panel replay, block verification and attribution. No strategy imports."""

import csv
import gzip
import json
import math
from datetime import datetime
from decimal import Decimal
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parent


def check_stats(case, peer, months, r):
    # Columns by shock sign, own count and sum, peer count and sum in own direction.
    z = np.zeros((len(months), 2, 4))
    for rows, base in [(case, 0), (peer, 2)]:
        for a in rows:
            z[months.index(a["date"][:6]), int(a["sign"] > 0), base : base + 2] += [
                1,
                -a["gross"] if base else a["net"],
            ]
    v = z.sum(axis=0)

    def estimator(v):
        n, x, m, y = v.T
        return np.array([sum(x), sum(x - y * n / m)]) / sum(n)

    vals = estimator(v)
    assert np.allclose(vals, [r["net"], r["diff"]], atol=1e-9)
    # Complex step differentiation, independent of fit formulas in the main run.
    influence = np.array([estimator(v + 1e-20j * row).imag / 1e-20 for row in z])
    n = len(months)
    blocks = np.random.default_rng(270).integers(n, size=(19999, math.ceil(n / 6), 1))
    draws = ((blocks + np.arange(6)) % n).reshape(19999, -1)[:, :n]
    for k, name in enumerate(["main", "excess"]):
        g = influence[:, k]
        # Sum of squares of 7-month rolling sums gives the same Bartlett kernel.
        std = np.linalg.norm(np.convolve(g, np.ones(7))) / math.sqrt(7)
        assert abs(vals[k] / std - r[name]["t"]) < 1e-7
        centered = g[draws].sum(axis=1)
        assert (1 + int(sum(centered >= vals[k] - 1e-9))) / 20000 == r[name]["p"]
        assert np.allclose(
            np.quantile(centered + vals[k], [0.025, 0.975]),
            r[name]["ci"],
            rtol=0,
            atol=1e-7,
        )


def replay(c, book, days, trades, metrics):
    prices = {}
    calc = {}
    for day, group in book.items():
        for code, r in group.items():
            prices.setdefault(code, {})[day] = r
    for i in range(21, len(days) - 5):
        now = book[days[i]]
        prev = book[days[i - 1]]
        if set(now) != set(prev):
            continue
        code = max(sorted(prev), key=lambda k: prev[k]["vol"])
        t = datetime.strptime(days[i], "%Y%m%d")
        if (datetime.strptime(code[-4:], "%y%m") - t).days < 10 or prev[code][
            "vol"
        ] < 1000:
            continue
        quotes = [prices[code].get(d, {}) for d in days[i - 21 : i + 1]]
        if any(not q.get("vol") or not q["close"] for q in quotes):
            continue
        change = [
            Decimal(quotes[j + 1]["close"] - quotes[j]["close"]) for j in range(21)
        ]
        rms = (sum(y**2 for y in change[:-1]) / 20).sqrt()
        oi = sum(r["oi"] for r in now.values()) - sum(r["oi"] for r in prev.values())
        if not oi or not rms or abs(change[-1]) < Decimal("1.5") * rms:
            continue
        calc[days[i]] = (code, i, oi, 1 if change[-1] * oi > 0 else -1)
    money = 20 if c == "TS" else 10

    def cost(d):
        if c == "TS":
            return 6 + (100 if d < "20231107" else 40)
        return 6 + (100 if c == "TL" else 50)

    for rule in ["M", "R"]:
        key = c + "-" + rule
        rows = trades[key]
        r = metrics[key]
        assert [a["date"] for a in rows] == [
            d for d, t in calc.items() if (t[2] > 0) == (rule == "M")
        ]
        occupied_until = ""
        balance = high = 1000000
        dd = 0
        for a in rows:
            code, i, oi, side = calc[a["date"]]
            assert (a["code"], a["oi"], a["side"], a["entry"], a["exit"]) == (
                code,
                oi,
                side,
                days[i + 1],
                days[i + 4],
            )
            bars = prices[code]
            for j, field, kind in [
                (1, "open", "net"),
                (2, "open", "late"),
                (1, "close", "close"),
            ]:
                first, last = days[i + j], days[i + j + 3]
                for day in (first, last):
                    bar = bars[day]
                    assert bar["vol"] and bar["low"] <= bar["open"] <= bar["high"]
                    assert (
                        abs(bar["open"] / bar["prev"] - 1)
                        < {"TS": 0.004, "TF": 0.0096, "T": 0.016, "TL": 0.028}[c]
                    )
                gain = money * side * (bars[last][field] - bars[first][field])
                assert gain - cost(first) - cost(last) == a[kind]
            if a["entry"] < occupied_until:
                assert a["book"] == "busy"
                continue
            assert a["book"] == "traded"
            occupied_until = a["exit"]
            balance -= cost(a["entry"])
            base = bars[a["entry"]]["open"]
            for day, mark in zip(days[i + 1 : i + 5], a["path"], strict=True):
                end = day == occupied_until
                px = bars[day]["open" if end else "settle"]
                balance += (px - base) * money * side
                if end:
                    balance -= cost(day)
                assert mark == [day, balance, 0 if end else px * money // 5]
                high = max(high, balance)
                dd = min(dd, balance / high - 1)
                base = px
        assert (
            balance == 1000000 + r["account"]["profit"]
            and abs(dd - r["account"]["dd"]) < 1e-10
        )
        peer = trades[c + ("-M" if rule == "R" else "-R")]
        check_stats(rows, peer, sorted({d[:6] for d in days[21:-5]}), r)


def attribute(rows):
    groups = []
    for e in rows:
        if e["book"] == "traded":
            groups.append(
                {
                    "date": e["date"],
                    "exit": e["exit"],
                    "side": e["side"],
                    "net": e["net"],
                    "skips": [],
                }
            )
        else:
            g = groups[-1]
            assert e["book"] == "busy" and e["entry"] < g["exit"]
            g["skips"].append(
                {"date": e["date"], "net": e["net"], "same": e["side"] == g["side"]}
            )
    skipped = [s for g in groups for s in g["skips"]]
    for g in groups:
        g["total"] = g["net"] + sum(s["net"] for s in g["skips"])
    total = sum(g["total"] for g in groups)
    assert total == sum(e["net"] for e in rows)
    return {
        "total": total,
        "realized": sum(g["net"] for g in groups),
        "busy": sum(s["net"] for s in skipped),
        "same": sum(s["same"] for s in skipped),
        "samePnl": sum(s["net"] for s in skipped if s["same"]),
        "reverse": sum(not s["same"] for s in skipped),
        "reversePnl": sum(s["net"] for s in skipped if not s["same"]),
        "best": max(groups, key=lambda g: g["total"]),
        "groups": [g for g in groups if g["skips"]],
    }


def verify():
    trades = json.loads(gzip.decompress((ROOT / "events.json.gz").read_bytes()))
    stats = json.loads((ROOT / "results.json").read_text())["rules"]
    tape = {}
    with gzip.open(ROOT / "treasury.csv.gz", "rt") as f:
        for row in csv.DictReader(f):
            code = row.pop("code")
            day = row.pop("date")
            tape.setdefault(code[:-4], {}).setdefault(day, {})[code] = {
                k: int(v) for k, v in row.items()
            }
    for c, book in tape.items():
        replay(c, book, sorted(book), trades, stats)
    assert min(
        max(r["main"]["p"], r["excess"]["p"]) for r in stats.values()
    ) * 8 > 1 and all(r["holm"] == 1 and not r["watch"] for r in stats.values())
    return {key: attribute(rows) for key, rows in trades.items()}


if __name__ == "__main__":
    result = verify()
    (ROOT / "overlap.json").write_text(json.dumps(result, indent=1) + "\n")
    for k, v in result.items():
        print(k, *list(v.values())[:7], v["best"])
