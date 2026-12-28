"""L-372. Paired schedules and symmetric attribution, in log basis points."""

import csv
import hashlib
import json
import math
from collections import defaultdict
from pathlib import Path
from statistics import mean, median

import numpy as np

HERE = Path(__file__).resolve().parent
SOURCES = [
    HERE.parent / f"short-term-qdii-{key}-2026-12-28" for key in ("inventory", "resale")
]
N = 9999
BLOCK = 26


def leg(rows, t, k):
    a = t + k
    b = a + 5
    if b >= len(rows):
        return {"status": "short", "bp": 0.0}
    if not rows[a]["sell"]:
        return {"status": "blocked", "bp": 0.0}
    end = next((j for j in range(b, len(rows)) if rows[j]["buy"]), None)
    if end is None:
        j = next(i for i in range(len(rows) - 1, a - 1, -1) if rows[i]["close"])
        factor = 0.999
        status = "marked"
    else:
        j = end
        factor = 999 / 1001
        status = "on" if j == b else "late"
    assert not any(r.get("split", 1) != 1 for r in rows[t + 1 : j + 1])
    x = rows[a]["close"]
    y = rows[j]["close"]
    return {
        "status": status,
        "sell": rows[a]["day"],
        "exit": rows[j]["day"],
        "x": x,
        "y": y,
        "bp": 10000 * math.log(x * factor / y),
    }


def pair(rows, i):
    left, right = (leg(rows, i, k) for k in (1, 2))
    record = {
        "day": rows[i]["day"],
        "one": left,
        "two": right,
        "delta": right["bp"] - left["bp"],
    }
    if left["status"] == right["status"] == "on":
        record["sale"] = 1e4 * math.log(right["x"] / left["x"])
        record["rebuy"] = 1e4 * math.log(left["y"] / right["y"])
        assert abs(record["sale"] + record["rebuy"] - record["delta"]) < 1e-8
    return record


def counts(legs):
    last = ""
    hits = 0
    out = {k: 0 for k in ("on", "short", "blocked", "late", "marked")}
    for leg in legs:
        out[leg["status"]] += 1
        if "sell" in leg:
            hits += leg["sell"] <= last
            last = max(last, leg["exit"] if leg["status"] != "marked" else "9999")
    return {**out, "conflicts": hits}


def summarize(items):
    diff = [t["delta"] for t in items]
    n = len(diff)
    clean = [r["delta"] for r in items if "sale" in r]
    return {
        "n": n,
        "mean": mean(diff),
        "median": median(diff),
        "positive": sum(x > 1e-9 for x in diff),
        "trim": mean(sorted(diff)[:-3]) if n > 3 else None,
        "clean": len(clean),
        "onTime": mean(clean) if clean else None,
        "one": counts([r["one"] for r in items]),
        "two": counts([r["two"] for r in items]),
    }


def decompose(matrix, actual):
    a, b = matrix["A"], matrix["B"]
    time = ((a["two"] - a["one"]) + (b["two"] - b["one"])) / 2
    selection = ((b["one"] - a["one"]) + (b["two"] - a["two"])) / 2
    residue = actual - (b["two"] - a["one"])
    assert abs(time + selection + residue - actual) < 1e-8
    return {"timing": time, "selection": selection, "lots": residue, "actual": actual}


def process(rows, trades, stats):
    pairs = {
        r["day"]: pair(rows, i)
        for i, r in enumerate(rows)
        if r["warning"] and i + 6 < len(rows)
    }
    matrix = {}
    summary = {}
    for key, mode, side in [("A", "main", "one"), ("B", "delay", "two")]:
        items = []
        for t in trades[mode]:
            p = pairs[t["signal"]]
            x = p[side]
            assert (x["sell"], x["exit"], x["x"], x["y"]) == (
                t["sell"],
                t["buy"],
                t["price"],
                t["buyPrice"],
            )
            p[key] = True
            items.append(p)
        assert len(items) == stats[mode]["done"] and not stats[mode]["open"]
        summary[key] = summarize(items)
        matrix[key] = {s: sum(t[s]["bp"] for t in items) for s in ["one", "two"]}
        real = 1e4 * math.log(stats[mode]["wealth"] / stats[mode]["hold"])
        assert (
            abs(
                real
                - 1e4
                * (sum(t["logGain"] for t in trades[mode]) + stats[mode]["idleLog"])
            )
            < 1e-7
        )
        assert not summary[key][side]["conflicts"]
        matrix[key]["residue"] = real - matrix[key][side]
    actual = 1e4 * math.log(stats["delay"]["wealth"] / stats["main"]["wealth"])
    parts = decompose(matrix, actual)
    assert abs(parts["lots"] - matrix["B"]["residue"] + matrix["A"]["residue"]) < 1e-7
    summary["all"] = summarize(
        [p for p in pairs.values() if p["two"]["status"] != "short"]
    )
    return {"matrix": matrix, "paired": summary, "parts": parts}, pairs


def block_interval(vector):
    n = len(vector)
    k = (n + BLOCK - 1) // BLOCK
    starts = np.random.default_rng(372).integers(0, n, (N, k))
    lens = np.minimum(BLOCK, n - BLOCK * np.arange(k))

    def totals(v):
        prefix = np.r_[0, np.cumsum(np.r_[v, v[: BLOCK - 1]])]
        return (prefix[starts + lens] - prefix[starts]).sum(axis=1)

    hits = totals(np.isfinite(vector).astype(int))
    sums = totals(np.nan_to_num(vector))
    valid = hits > 0
    return np.percentile(sums[valid] / hits[valid], [2.5, 97.5]).tolist(), int(
        (~valid).sum()
    )


def pooled(days, codes, events):
    dates = defaultdict(list)
    for c in codes:
        for d, p in events[c].items():
            if p["two"]["status"] != "short":
                dates[d].append(p)
    daily = []
    vector = np.full(len(days), np.nan)
    for i, d in enumerate(days):
        if d not in dates:
            continue
        group = dates[d]
        clean = [p for p in group if "sale" in p]
        v = {
            "day": d,
            "n": len(group),
            "clean": len(clean),
            "delta": mean(p["delta"] for p in group),
        }
        if clean:
            for key in ["sale", "rebuy", "delta"]:
                v["on_" + key] = mean(p[key] for p in clean)
        vector[i] = v["delta"]
        daily.append(v)
    interval, empty = block_interval(vector)

    def value(k, group=daily):
        values = [x[k] for x in group if k in x]
        return mean(values) if values else None

    return {
        "n": sum(v["n"] for v in daily),
        "days": len(daily),
        "mean": value("delta"),
        "positive": sum(v["delta"] > 1e-9 for v in daily),
        "interval": interval,
        "empty": empty,
        "early": value("delta", [v for v in daily if v["day"] < "2025"]),
        "late": value("delta", [v for v in daily if v["day"] >= "2025"]),
        "clean": sum(v["clean"] for v in daily),
        "cleanDays": sum(bool(v["clean"]) for v in daily),
        "onTime": value("on_delta"),
        "sale": value("on_sale"),
        "rebuy": value("on_rebuy"),
    }, daily


def run():
    hashes = {}
    events = {}
    out = {}
    days = None
    groups = {}
    for label, path in zip(["old", "new"], SOURCES, strict=True):
        for name in ["daily.csv", "results.json", "trades.json"]:
            hashes[path.name + "/" + name] = hashlib.sha256(
                (path / name).read_bytes()
            ).hexdigest()
        trades = json.loads((path / "trades.json").read_text())
        results = json.loads((path / "results.json").read_text())
        groups[label] = list(trades)
        with (path / "daily.csv").open() as file:
            ledger = list(csv.DictReader(file))
        for c, orders in trades.items():
            rows = [
                {
                    "day": r["day"],
                    **{
                        k: int(r[k])
                        for k in ["warning", "sell", "buy", "close", "split"]
                        if k in r
                    },
                }
                for r in ledger
                if r["code"] == c
            ]
            dates = [r["day"] for r in rows]
            if days is None:
                days = dates
            assert days == dates and len(days) == 1091
            s, events[c] = process(rows, orders, results[c]["cases"])
            out[c] = {"name": results[c]["name"], **s}
            print(
                c,
                [
                    (k, t["n"], round(t["mean"], 2), round(t["trim"], 2))
                    for k, t in s["paired"].items()
                ],
                [round(v / 100, 2) for v in s["parts"].values()],
            )
    groups["all"] = list(events)
    panels = {}
    pool = {}
    for k, codes in groups.items():
        pool[k], panels[k] = pooled(days[:-7], codes, events)
        print(k, pool[k])
    for key, content in [
        ("inputs", hashes),
        ("results", out),
        ("events", events),
        ("pooled", pool),
        ("daily", panels),
    ]:
        (HERE / f"{key}.json").write_text(
            json.dumps(content, ensure_ascii=False, indent=2, allow_nan=False) + "\n"
        )


if __name__ == "__main__":
    run()
