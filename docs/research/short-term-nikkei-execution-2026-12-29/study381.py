"""L-381. Frozen skipped entries, hour capacity and a separate inventory strategy."""

import gzip
import json
import math
import sys
from statistics import mean
from types import SimpleNamespace

from capture381 import CODES, HERE

OIL = HERE.with_name("short-term-oil-premium-2026-12-29")
sys.path.insert(0, str(OIL))
import itertools

import study380 as oil

lib = oil.lib
base = oil.base
read = lib.read
P = oil.audit.HERE
OLD = lib.OLD
START = "2022-09-01"
REFORM = "2026-07-06"
MATURITY = "2025"


def setup():
    days = [r[0] for r in read(OLD, "prices")["510300"]["rows"] if r[0] >= "2022-06-01"]
    raw = read(OLD, "prices") | read(P, "prices")
    ev = read(OLD, "evidence") | read(P, "evidence")
    halt = {
        k: v
        for d in (OLD, P)
        for k, v in json.loads((d / "halts.json").read_text()).items()
    }
    normal, strict = base.dates(ev, halt)
    tape = read(HERE, "tape")
    events = read(oil.audit.PREV, "events") | read(P, "events")
    m = SimpleNamespace(
        days=days,
        p={},
        limits={},
        normal=normal,
        strict=strict,
        closed=normal,
        closes={},
        nav={},
        idx={d: i for i, d in enumerate(days)},
        bars={},
        flags={},
    )
    for c in CODES:
        f = tape[c]
        prices = {r[0]: r[2] for r in raw[c]["rows"]}
        assert not raw[c]["actions"]["dividends"] and not raw[c]["actions"]["splits"]
        m.nav[c] = ev[c]["nav"]
        m.closes[c] = prices
        m.p[c] = [(None, lib.milli(prices[d])) for d in days]
        m.limits[c] = [None] + [
            ((p * 9 + 5) // 10, (p * 11 + 5) // 10) for _, p in m.p[c][:-1]
        ]
        m.bars[c] = {k: x["rows"] for k, x in f.items()}
        assert len(m.bars[c]["240"]) == len(days)
        assert all(
            m.bars[c]["240"][d][2] == v for d, (_, v) in zip(days, m.p[c], strict=True)
        )
        # The three zero daily volumes were cross-checked by L-379, prices agree.
        for d, bar in m.bars[c]["240"].items():
            if bar[3] == 0:
                assert c == "159866" and d in ["2023-12-13", "2023-12-14", "2023-12-19"]
                bar[3] = 100 * int(next(r[5] for r in raw[c]["rows"] if r[0] == d))
        m.flags[c] = oil.signals(m, c, 3)
        assert len(events[c]) == len(days) - 9
        for i, r in enumerate(events[c], 3):
            assert r["high"] == m.flags[c][i] and r["date"] == days[i]
            v = base.trade(m, c, i)
            assert all(
                v.get(k) == r.get(k) for k in ("status", "entry", "exit", "buy", "sell")
            )
    return m, events


def lot(budget, px):
    return budget * 10000000 // (px * 10010 * 100) * 100


def capacity(vol):
    return vol // 10000 * 100


def screen(orders, tape):
    def count(cols):
        return {
            "over1": sum(any(n * 100 > vol for vol in v) for n, v in cols),
            "over100": sum(any(n > vol for vol in v) for n, v in cols),
        }

    out = {}
    for scale, q in tape.items():
        ok = [(n, days) for n, days in orders if all(d in q for d in days)]

        def matched(k, ok=ok):
            return count([(n, [tape[k][d][3] for d in dates]) for n, dates in ok])

        out[scale] = {
            "n": len(ok),
            "start": min(q),
            "full": matched("240"),
            "bar": matched(scale),
        }
    return out


def trade(m, c, r, budget, mode="close", scale="60"):
    # Work in units of 1e-7 CNY. No intraday borrowing, no early sale.
    initial = budget * 10_000_000
    a = m.idx[r["entry"]]
    b = a + 5
    last = min(b + 20, len(m.days) - 1)

    def order(j, side):
        h = m.bars[c][scale].get(m.days[j])
        x = m.p[c][j][1]
        if mode == "unlimited":
            return x, 10**12 if base.can(m, c, j, side) else 0
        if not h or not h[0] <= x <= h[1] or not base.can(m, c, j, side):
            return x, 0
        if mode != "close":
            x = h[int((mode == "bad") == (side == "buy"))]
        return x, capacity(h[3])

    price, cap = order(a, "buy")
    want = lot(budget, price)
    n = min(cap, want)
    cash = initial - price * n * 10010
    assert cash >= 0
    left = n
    fills = []
    for j in range(b, last + 1):
        if not left:
            break
        p, v = order(j, "sell")
        amount = min(v, left)
        if amount:
            cash += p * amount * 9990
            left -= amount
            fills.append([m.days[j], amount, p])
    cash += left * m.p[c][last][1] * 10000
    return {
        "gain": 100 * (1 - cash / initial),
        "n": n,
        "want": want,
        "left": left,
        "buy": price,
        "fills": fills,
        "delayed": bool(n and (left or fills[-1][0] > m.days[b])),
    }


def group(rows):
    return {
        "n": len(rows),
        "gain": mean(t["gain"] for t in rows),
        "zero": sum(not t["n"] for t in rows),
        "partial": sum(0 < t["n"] < t["want"] for t in rows),
        "delayed": sum(t["delayed"] for t in rows),
        "pending": sum(t["left"] > 0 for t in rows),
    }


def check(m, c, events, budget):
    orders = [
        (lot(budget, r["buy"]), [r["entry"], r["exit"]])
        for r in events
        if r["high"] and r["status"] == "sold"
    ]
    subset = [r for r in events if r["entry"] >= START and r["high"] is not None]
    details = []
    summary = {}
    for r in subset:
        details.append(
            {
                "day": r["date"],
                "high": r["high"],
                **{
                    k: trade(m, c, r, budget, k)
                    for k in ("close", "unlimited", "bad", "good")
                },
            }
        )
    for k in ("close", "unlimited", "bad", "good"):
        h = group([r[k] for r in details if r["high"]])
        l = group([r[k] for r in details if not r["high"]])
        summary[k] = {"high": h, "rest": l, "diff": h["gain"] - l["gain"]}
    # Post-hoc, fixed common period. Keep pending positions and mark at last available close.
    recent = {}
    for row, detail in zip(subset, details, strict=True):
        if row["high"] and row["entry"] >= "2026-07-27":
            detail["recent"] = {
                k: trade(m, c, row, budget, scale=k) for k in ("60", "15", "5")
            }
    recent_rows = [r for r in details if "recent" in r]
    for k in ("60", "15", "5"):
        recent[k] = group([r["recent"][k] for r in recent_rows])
    recent["unlimited"] = group([r["unlimited"] for r in recent_rows])
    return {
        "volume": screen(orders, m.bars[c]),
        "methods": summary,
        "recent": recent,
    }, details


def quality(m, c):
    out = {}
    for k, q in m.bars[c].items():
        out[k] = {}
        for label, before in [("before", True), ("after", False)]:
            sub = [
                (m.p[c][m.idx[d]][1], v) for d, v in q.items() if (d < REFORM) == before
            ]
            out[k][label] = {
                "n": len(sub),
                "diff": sum(p != v[2] for p, v in sub),
                "outside": sum(not v[0] <= p <= v[1] for p, v in sub),
            }
    return out


def run():
    m, events = setup()
    results = {}
    paths = {}
    for c in CODES:
        v = oil.value_series(m, c)
        b = oil.summary_b(m, c, v)
        for key, early in [("before", True), ("after", False)]:
            b[key] = 100 * sum(
                math.log(y["value"] / x["value"] * x["hold"] / y["hold"])
                for x, y in itertools.pairwise(v)
                if (y["day"] < MATURITY) == early
            )
        b["volume"] = screen(
            [
                (abs(y["units"] - x["units"]), [y["day"]])
                for x, y in itertools.pairwise(v)
                if x["units"] != y["units"]
            ],
            m.bars[c],
        )
        results[c] = {"B": b, "quality": quality(m, c), "A": {}}
        paths[c] = {"daily": v}
        for budget in [100000, 1000000]:
            results[c]["A"][budget], paths[c][budget] = check(m, c, events[c], budget)
    tests = {c: s["B"] for c, s in results.items()}
    previous = json.loads((OIL / "results.json").read_text())
    family = {
        **{c: dict(v) for c, v in tests.items()},
        **{c: s["B"] for c, s in previous.items()},
    }
    base.holm(family)
    base.holm(tests)
    for c, v in tests.items():
        v["holm7"] = family[c]["holm"]
        v["watch"] = oil.decision_b(v) and v["holm7"] <= 0.05
        print(c, v["rounds"], v["t"], v["holm"], v["holm7"], v["watch"])
    (HERE / "results.json").write_text(
        json.dumps(results, indent=2, allow_nan=False) + "\n"
    )
    (HERE / "paths.json.gz").write_bytes(
        gzip.compress(
            json.dumps(paths, separators=(",", ":"), allow_nan=False).encode(), mtime=0
        )
    )


if __name__ == "__main__":
    run()
