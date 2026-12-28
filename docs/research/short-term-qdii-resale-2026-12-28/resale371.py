"""L-371: transfer the frozen inventory rule, attribute all eight accounts."""

import csv
import hashlib
import json
import math
import sys
from pathlib import Path

import numpy as np

HERE = Path(__file__).resolve().parent
BASE = HERE.parent / "short-term-qdii-inventory-2026-12-28"
TRANSFER = HERE.parent / "short-term-qdii-transfer-2026-12-28"
sys.path[:0] = [str(BASE), str(TRANSFER)]
from inventory369 import SCENARIOS, drawdown, grade, infer, simulate
from transfer365 import FUNDS, OLD, base, market, read, split


def panels():
    raw = read(OLD, "prices") | read(TRANSFER, "prices")
    q = read(OLD, "mirror") | read(TRANSFER, "mirror")
    notices = read(TRANSFER, "evidence")
    details = json.loads((TRANSFER / "halts.json").read_text())
    closed, strict = base.dates(notices, details)
    days = [r[0] for r in raw["510300"]["rows"] if r[0] >= "2022-05-31"]
    assert days[1] == "2022-06-01" and days[-1] == "2026-11-27"
    m = market(days, raw)
    mirror = market(days, raw, q)
    m.closed = closed
    for code in FUNDS:
        assert m.p[code] == mirror.p[code]
        ids = base.signals(days, notices[code]["notices"])
        rows = []
        for i in range(1, len(days)):
            rows.append(
                {
                    "day": days[i],
                    "close": m.p[code][i][1] if m.p[code][i] else 0,
                    "split": split(code, days[i - 1], days[i]),
                    "warning": int(i in ids),
                    "sell": int(base.can(m, code, i, "sell")),
                    "buy": int(base.can(m, code, i, "buy")),
                    "blocked": int((code, days[i]) in strict),
                }
            )
        yield code, rows


def fixed(history):
    # No distributions. Passive price growth excludes unchanged starting cash.
    w = np.array([1 - v["cash"] / v["wealth"] for v in history[:-1]])
    passive = np.array([v["hold"] - history[0]["cash"] for v in history])
    r = passive[1:] / passive[:-1] - 1
    years = np.array([v["day"][:4] for v in history[1:]])
    weights = {y: float(w[years == y].mean()) for y in sorted(set(years))}
    values = (
        100000 * np.r_[1, np.cumprod(1 + r * np.array([weights[y] for y in years]))]
    )
    return {
        "weights": weights,
        "end": float(values[-1]),
        "dd": drawdown(values),
    }, values


def explain(journal, nav, stats):
    nav_log = remaining = missing = fee = residual = pending = 0.0
    matched = done = 0
    entries = []
    for t in journal:
        if "buy" not in t:
            pending += t["logGain"]
            continue
        done += 1
        a, b = t["sell"], t["buy"]
        gross = math.log(t["price"] / t["buyPrice"])
        charge = math.log(999 / 1001)
        fee += charge
        residual += t["logGain"] - gross - charge
        item = {"sell": a, "buy": b, "gross": 100 * gross, "net": 100 * t["logGain"]}
        if a in nav and b in nav:
            move = math.log(nav[a] / nav[b])
            nav_log += move
            remaining += gross - move
            matched += 1
            item.update(nav=100 * move, other=100 * (gross - move))
        else:
            missing += gross
        entries.append(item)
    residue = residual + stats["idleLog"]
    total = math.log(stats["wealth"] / stats["hold"])
    assert (
        done == stats["done"]
        and abs(nav_log + remaining + fee + missing + residue + pending - total) < 1e-10
    )
    return {
        "done": done,
        "matched": matched,
        "nav": 100 * nav_log,
        "other": 100 * remaining,
        "missing": 100 * missing,
        "fee": 100 * fee,
        "rounding": 100 * residue,
        "pending": 100 * pending,
        "total": 100 * total,
        "edge": stats["edge"],
    }, entries


def run():
    results = {}
    trades = {}
    daily = []
    for code, rows in panels():
        cases = {}
        trades[code] = {}
        for mode, args in SCENARIOS.items():
            s, t, h, x = simulate(rows, **args)
            cases[mode] = s
            trades[code][mode] = t
            if mode == "main":
                benchmark, values = fixed(h)
                results[code] = {
                    "name": FUNDS[code],
                    "cases": cases,
                    **infer(x, code),
                    "fixed": benchmark,
                }
                daily.extend(
                    {"code": code, **row, **record, "fixed": round(float(mark), 7)}
                    for row, record, mark in zip(rows, h, values, strict=True)
                )
    grade(results)
    evidence = read(OLD, "evidence") | read(TRANSFER, "evidence")
    old = json.loads((BASE / "results.json").read_text())
    original = json.loads((BASE / "trades.json").read_text())
    attribution = {}
    rounds = {}
    for code, series in (original | trades).items():
        record = (old | results)[code]
        stats = record["cases"]["main"]
        a, detail = explain(series["main"], evidence[code]["nav"], stats)
        attribution[code] = {"name": record["name"], **a}
        rounds[code] = detail
        print(
            code,
            record["watch"],
            stats["done"],
            round(stats["edge"], 2),
            round(a["nav"], 2),
            round(a["other"], 2),
        )
    hashes = {}
    for src, names in [
        (OLD, ["prices.json.gz", "mirror.json.gz", "evidence.json.gz"]),
        (
            TRANSFER,
            ["prices.json.gz", "mirror.json.gz", "evidence.json.gz", "halts.json"],
        ),
        (BASE, ["trades.json", "results.json"]),
    ]:
        for name in names:
            hashes[src.name + "/" + name] = hashlib.sha256(
                (src / name).read_bytes()
            ).hexdigest()
    for name, data in [
        ("results", results),
        ("trades", trades),
        ("attribution", attribution),
        ("rounds", rounds),
        ("inputs", hashes),
    ]:
        (HERE / f"{name}.json").write_text(
            json.dumps(data, ensure_ascii=False, allow_nan=False, indent=2) + "\n"
        )
    with (HERE / "daily.csv").open("w", newline="") as f:
        w = csv.DictWriter(f, fieldnames=list(daily[0]), lineterminator="\n")
        w.writeheader()
        w.writerows(daily)


if __name__ == "__main__":
    run()
