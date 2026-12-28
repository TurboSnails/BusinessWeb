"""L-369. Integer units of 1e-7 CNY, prices in 0.001 CNY. No cash injections."""

import csv
import hashlib
import json
import sys
from pathlib import Path

import numpy as np

HERE = Path(__file__).resolve().parent
SRC = HERE.parent / "short-term-qdii-gap-2026-12-28"
sys.path.insert(0, str(SRC))
from warning364 import FUNDS, START, Market, can, dates, load, signals
from warning364 import SRC as RAW

UNIT = 10000000
SCENARIOS = {
    "main": {},
    "free": {"fee": 0},
    "double": {"fee": 20},
    "delay": {"lag": 2},
    "strict": {"strict": True},
    "tick": {"slip": 1},
}


def make_panel():
    raw = load("prices")
    m = Market(raw)
    mirror = Market(raw, load("mirror"))
    notices = load("evidence")
    blocks = dates(notices, json.loads((RAW / "halts.json").read_text()))
    start = m.days.index(START)
    assert m.days[-1] == "2026-11-27"
    panels = {}
    for c in FUNDS:
        assert m.p[c][start] and not any(i >= start for i in m.action[c])
        ann = signals(m.days, notices[c]["notices"])
        rows = []
        for i in range(start, len(m.days)):
            price = m.p[c][i]
            alt = mirror.p[c][i]
            assert (price and price[1]) == (alt and alt[1])
            m.closed = blocks[0]
            rows.append(
                {
                    "day": m.days[i],
                    "close": price[1] if price else 0,
                    "warning": int(i in ann),
                    "sell": int(can(m, c, i, "sell")),
                    "buy": int(can(m, c, i, "buy")),
                    "blocked": int((c, m.days[i]) in blocks[1]),
                }
            )
        panels[c] = rows
    return panels


def drawdown(a):
    return 100 * float(np.min(a / np.maximum.accumulate(a) - 1))


def relative(logs):
    return float(100 * np.expm1(sum(logs)))


def simulate(rows, fee=10, lag=1, strict=False, slip=0):
    price = rows[0]["close"]
    units = initial = 100000 * UNIT // (price * 10000 * 100) * 100
    benchmark_units = initial
    cash = tail = 100000 * UNIT - initial * price * 10000
    pending = due = None
    n = len(rows)
    journal = []
    history = []
    ignored = failed = 0
    for i, r in enumerate(rows):
        # L-371 includes one forward split before the first disclosure.
        if r.get("split", 1) != 1:
            assert i > 0 and r["close"] and not journal and pending is None
            units *= r["split"]
            benchmark_units *= r["split"]
        price = r["close"] or price
        day = r["day"]
        ok = not strict or not r["blocked"]
        if i == pending:
            pending = None
            if ok and r["sell"]:
                cash += units * (price - slip) * (10000 - fee)
                journal.append(
                    {
                        "signal": rows[i - lag]["day"],
                        "sell": day,
                        "price": price - slip,
                        "before": units,
                        "cash": cash / UNIT,
                        "due": rows[i + 5]["day"],
                    }
                )
                units = 0
                due = i + 5
            else:
                failed += 1
        if due is not None and i >= due and ok and r["buy"]:
            cost = (price + slip) * (10000 + fee)
            units = cash // (cost * 100) * 100
            assert units > 0
            cash -= cost * units
            journal[-1].update(
                buy=day,
                buyPrice=price + slip,
                after=units,
                tail=cash / UNIT,
                late=i - due,
            )
            due = None
        if r["warning"] and i + lag + 5 < n:
            if units and pending is None:
                pending = i + lag
            else:
                ignored += 1
        assert cash >= 0 and units % 100 == 0
        history.append(
            {
                "day": day,
                "units": units,
                "cash": cash / UNIT,
                "wealth": (cash + price * 10000 * units) / UNIT,
                "hold": (tail + price * 10000 * benchmark_units) / UNIT,
            }
        )
    active = np.array([v["wealth"] for v in history])
    passive = np.array([v["hold"] for v in history])
    ratio = active / passive
    logs = np.diff(np.log(ratio))
    years = np.array([v["day"][:4] for v in history[1:]])
    index = {r["day"]: i for i, r in enumerate(history)}
    gains = []
    # Residual cash differs between accounts between round trips. Attribute
    # mark-to-market before the sale to that idle leg, not the trading rule.
    idle = []
    prev_ratio = 1.0
    for tr in journal:
        end = index[tr["buy"]] if "buy" in tr else n - 1
        sell = index[tr["sell"]]
        prior = history[sell - 1]
        marked = prior["cash"] + prior["units"] * rows[sell]["close"] / 1000
        before = marked / passive[sell]
        idle.append(float(np.log(before / prev_ratio)))
        change = float(np.log(ratio[end] / before))
        prev_ratio = ratio[end]
        tr["logGain"] = change
        tr["relative"] = relative([change])
        gains.append(change)
    idle.append(float(np.log(ratio[-1] / prev_ratio)))
    assert abs(sum(gains) + sum(idle) - sum(logs)) < 1e-10
    done = [t for t in journal if "buy" in t]
    stats = {
        "done": len(done),
        "open": int(due is not None),
        "ignored": ignored,
        "failed": failed,
        "less": sum(t["after"] < t["before"] for t in done),
        "late": sum(t["late"] > 0 for t in done),
        "initial": initial,
        "final": units,
        "cashDays": sum(not v["units"] for v in history),
        "hold": float(passive[-1]),
        "wealth": float(active[-1]),
        "edge": float(active[-1] - passive[-1]),
        "dd": drawdown(active),
        "holdDD": drawdown(passive),
        "relDD": drawdown(ratio),
        "relative": relative(logs),
        "early": relative(logs[years < "2025"]),
        "latePeriod": relative(logs[years >= "2025"]),
        "trim": relative(sorted(gains)[:-3] + idle),
        "idleLog": sum(idle),
        "annual": {y: relative(logs[years == y]) for y in sorted(set(years))},
        "omit": {y: relative(logs[years != y]) for y in sorted(set(years))},
    }
    return stats, journal, history, logs


def infer(x, c):
    n = len(x)
    centered = x - x.mean()
    var = centered @ centered + 2 * sum(
        (1 - h / 26) * (centered[h:] @ centered[:-h]) for h in range(1, 26)
    )
    if var <= 0:
        return {"t": None, "p": 1.0}
    rng = np.random.default_rng(369 + int(c))
    k = (n + 25) // 26
    starts = rng.integers(n, size=(9999, k))
    lengths = np.minimum(26, n - 26 * np.arange(k))
    prefix = np.r_[0, np.cumsum(np.r_[centered, centered[:25]])]
    totals = (prefix[starts + lengths] - prefix[starts]).sum(axis=1)
    return {
        "t": float(x.sum() / np.sqrt(var)),
        "p": (1 + int((totals >= x.sum()).sum())) / 10000,
    }


def grade(out):
    floor = 0
    for i, r in enumerate(sorted(out.values(), key=lambda v: v["p"])):
        floor = min(1, max(floor, (len(out) - i) * r["p"]))
        r["holm"] = floor
        a = r["cases"]["main"]
        r["watch"] = bool(
            a["done"] >= 30
            and (r["t"] or 0) >= 2.5
            and floor <= 0.05
            and all(v["edge"] > 0 and v["open"] == 0 for v in r["cases"].values())
            and min(a["early"], a["latePeriod"], a["trim"], *a["omit"].values()) > 0
        )


def run():
    panel = make_panel()
    out = {}
    daily = []
    trades = {}
    for code, rows in panel.items():
        cases = {}
        trades[code] = {}
        for key, args in SCENARIOS.items():
            s, j, h, x = simulate(rows, **args)
            cases[key] = s
            trades[code][key] = j
            if key == "main":
                out[code] = {"name": FUNDS[code], "cases": cases, **infer(x, code)}
                daily.extend(
                    {"code": code, **r, **v} for r, v in zip(rows, h, strict=True)
                )
    grade(out)
    hashes = {
        p: hashlib.sha256((RAW / p).read_bytes()).hexdigest()
        for p in ["prices.json.gz", "mirror.json.gz", "evidence.json.gz", "halts.json"]
    }
    for name, obj in [("results", out), ("trades", trades), ("inputs", hashes)]:
        (HERE / f"{name}.json").write_text(
            json.dumps(obj, indent=2, ensure_ascii=False, allow_nan=False) + "\n"
        )
    with (HERE / "daily.csv").open("w", newline="") as f:
        w = csv.DictWriter(f, fieldnames=list(daily[0]), lineterminator="\n")
        w.writeheader()
        w.writerows(daily)
    for c, v in out.items():
        print(c, v["watch"], v["t"], v["holm"], v["cases"]["main"])
        print([(k, round(r["edge"]), r["open"]) for k, r in v["cases"].items()])


if __name__ == "__main__":
    run()
