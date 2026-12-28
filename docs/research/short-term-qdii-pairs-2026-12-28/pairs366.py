"""L-366: select one ETF with new cash. Prices in mills, returns in percentage points."""

import gzip
import hashlib
import json
import sys
from collections import Counter
from pathlib import Path
from statistics import mean, median

import numpy as np

HERE = Path(__file__).resolve().parent
TRANSFER = HERE.parent / "short-term-qdii-transfer-2026-12-28"
sys.path.insert(0, str(TRANSFER))
from transfer365 import OLD, base, read, split

PAIRS = {
    "日经 225": ("513520", "513000"),
    "标普 500": ("513500", "159612"),
    "纳指 100": ("513100", "159941"),
}


def average(rows, k):
    return mean(r[k] for r in rows) if rows else None


def execute(m, c, i, tick, delay):
    r = base.trade(m, c, i, delay)
    if r["status"] == "cash":
        return {"entry": r["entry"], "status": "cash", "net": 0.0}
    k = split(c, r["entry"], r["exit"])
    return {
        key: r[key] for key in ["entry", "exit", "status", "buy", "sell", "late"]
    } | {
        "tick": tick,
        "split": k,
        "net": -base.gain(r["buy"] + tick, (r["sell"] - tick) * k),
        "gross": 100 * (k * r["sell"] / r["buy"] - 1),
    }


def paired(row, legs):
    a = legs[row["pick"]]
    b = legs[row["warn"]]
    default = legs[row["default"]]
    return {
        "choice": a["net"],
        "other": b["net"],
        "liquid": default["net"],
        "diff": a["net"] - default["net"],
        "pair": a["net"] - b["net"],
        "timely": all(x["status"] == "sold" and x["late"] == 0 for x in legs.values()),
        "marked": any(x["status"] == "marked" for x in legs.values()),
    }


def orders(m, r, ticks=1, delay=0):
    return {
        c: execute(m, c, r["i"], 0 if c == r["default"] else ticks, delay)
        for c in [r["pick"], r["warn"]]
    }


def account(rows):
    money = [100000 * 10**6] * 2  # micro-yuan
    end = ""
    log = []
    for r in rows:
        if r["date"] < end:
            continue
        shares = []
        for i, c in enumerate([r["pick"], r["default"]]):
            t = r["legs"][c]
            end = max(end, t.get("exit", t["entry"]))
            if t["status"] == "cash":
                shares.append(0)
                continue
            buy = (t["buy"] + t["tick"]) * 1001
            sell = (t["sell"] - t["tick"]) * 999 * t["split"]
            qty = money[i] // (100 * buy) * 100
            money[i] += qty * (sell - buy)
            shares.append(qty)
        log.append(
            {
                "date": r["date"],
                "end": end,
                "qty": shares,
                "switch": r["pick"] != r["default"] and any(shares),
                "assets": [x / 1e6 for x in money],
            }
        )
    return {
        "plans": len(log),
        "changes": sum(x["switch"] for x in log),
        "filled": [sum(x["qty"][i] > 0 for x in log) for i in range(2)],
        "paths": log,
        "returns": [(x / 1e9 - 100) for x in money],
        "diff": (money[0] - money[1]) / 1e9,
    }


def infer(rows, n, start, seed):
    u = np.zeros(n)
    mu = average(rows, "diff")
    for r in rows:
        u[r["i"] - start] = (r["diff"] - mu) * n / len(rows)
    den = u @ u + 2 * sum((1 - h / 26) * (u[h:] @ u[:-h]) for h in range(1, 26))
    if den <= 0:
        return {"t": None, "p": 1.0}
    begins = np.random.default_rng(seed).integers(0, n, size=(9999, (n + 25) // 26))
    lens = np.minimum(26, n - 26 * np.arange(begins.shape[1]))
    total = np.r_[0, np.cumsum(np.r_[u, u[:25]])]
    draws = (total[begins + lens] - total[begins]).sum(axis=1) / n
    return {
        "t": float(n * mu / np.sqrt(den)),
        "p": (1 + int((draws >= mu).sum())) / 10000,
    }


def stats(rows):
    return {
        "n": len(rows),
        "marked": sum(r["marked"] for r in rows),
        **{k: average(rows, k) for k in ("choice", "other", "liquid", "diff", "pair")},
    }


def describe(m, ev, r):
    a, b = r["pick"], r["warn"]
    x, y = r["legs"][a], r["legs"][b]
    if r["timely"]:
        r["gross"] = x["gross"] - y["gross"]
        t, u = x["entry"], x["exit"]
        if all(t in ev[c]["nav"] and u in ev[c]["nav"] for c in (a, b)):

            def growth(c):
                return ev[c]["nav"][u] * split(c, t, u, True) / ev[c]["nav"][t]

            r["nav"] = 100 * (growth(a) - growth(b))
            r["residual"] = r["gross"] - r["nav"]
    i = r["i"]
    if all(
        m.p[c][j] and (c, m.days[j]) not in m.closed for c in (a, b) for j in (i, i + 1)
    ):

        def lead(c):
            return m.p[c][i + 1][1] * split(c, m.days[i], m.days[i + 1]) / m.p[c][i][1]

        r["lead"] = 100 * (lead(a) - lead(b))


def signal(i, m, pair, ids, amounts):
    codes = [c for c in pair if i in ids[c]]
    if len(codes) != 1:
        return len(codes)
    warn = codes[0]
    pick = next(c for c in pair if c != warn)
    med = {c: median(amounts[c][i - 19 : i + 1]) for c in pair}
    return {
        "i": i,
        "date": m.days[i],
        "pick": pick,
        "warn": warn,
        "ids": ids[warn][i],
        "amount": med,
        "default": min(pair, key=lambda c: (-med[c], c)),
    }


def panel(m, q, pair, raw, ev, normal, stress):
    ids = {c: base.signals(m.days, ev[c]["notices"]) for c in pair}
    amounts = {}
    start = m.days.index(base.START)
    for c in pair:
        vals = {x[0]: float(x[6]) for x in raw[c]["rows"]}
        amounts[c] = [vals.get(d, 0.0) for d in m.days]
        start = max(start, m.days.index(min(vals)) + 19)
        assert not raw[c]["actions"]["dividends"]
    rows = []
    counts = Counter()
    m.closed = q.closed = normal
    for i in range(start, len(m.days) - 6):
        r = signal(i, m, pair, ids, amounts)
        if isinstance(r, int):
            counts[r] += 1
            continue
        r["legs"] = orders(m, r)
        r.update(paired(r, r["legs"]))
        describe(m, ev, r)
        for k, t in [("none", 0), ("two", 2)]:
            r[k] = paired(r, orders(m, r, ticks=t))
        r["mirror"] = paired(r, orders(q, r))
        if i + 7 < len(m.days):
            r["delay"] = paired(r, orders(m, r, delay=1))
        m.closed = stress
        r["stress"] = paired(r, orders(m, r))
        m.closed = normal
        rows.append(r)
    n = len(m.days) - 6 - start
    assert n == len(rows) + counts[0] + counts[2]
    changes = [r for r in rows if r["pick"] != r["default"]]
    s = stats(rows)
    s.update(infer(rows, n, start, 366 + int(pair[0])))
    s.update(
        first=m.days[start],
        calendar=n,
        neither=counts[0],
        both=counts[2],
        changes=stats(changes),
        account=account(rows),
        directions={c: stats([r for r in rows if r["warn"] == c]) for c in pair},
        before=stats([r for r in rows if r["date"] < base.CUT]),
        after=stats([r for r in rows if r["date"] >= base.CUT]),
        timely=stats([r for r in rows if r["timely"]]),
        trim=mean(sorted(r["diff"] for r in rows)[:-10]) if len(rows) > 10 else None,
        wins=sum(r["diff"] > 0 for r in rows),
        losses=sum(r["diff"] < 0 for r in rows),
    )
    for k in ("none", "two", "delay", "stress", "mirror"):
        s[k] = stats([r[k] for r in rows if k in r])
    for k in ("lead", "gross", "nav", "residual"):
        sub = [r for r in rows if k in r]
        s[k] = {"n": len(sub), "mean": average(sub, k)}
    return s, rows


def passed(s):
    return (
        s["n"] >= 100
        and s["changes"]["n"] >= 30
        and s["account"]["plans"] >= 30
        and s["account"]["changes"] >= 10
        and (s["t"] or 0) >= 2.5
        and s["holm"] <= 0.05
        and not s["marked"]
        and not s["stress"]["marked"]
        and all(
            (s[k]["diff"] or 0) > 0
            for k in ("before", "after", "two", "delay", "stress", "timely", "account")
        )
        and min(s["trim"], s["diff"], s["pair"]) > 0
    )


def run():
    raw = read(OLD, "prices")
    codes = ["510300", *(c for pair in PAIRS.values() for c in pair)]
    raw = {c: raw[c] for c in codes}
    ev = read(OLD, "evidence") | read(TRANSFER, "evidence")
    halt = {
        str(i) + key: v
        for i, folder in enumerate([OLD, TRANSFER])
        for key, v in json.loads((folder / "halts.json").read_text()).items()
    }
    normal, stress = base.dates(ev, halt)
    m = base.Market(raw)
    q = base.Market(raw, read(OLD, "mirror"))
    results = {}
    events = {}
    for name, pair in PAIRS.items():
        results[name], events[name] = panel(m, q, pair, raw, ev, normal, stress)
    base.holm(results)
    for name, s in results.items():
        s["watch"] = passed(s)
        print(
            name,
            s["n"],
            s["changes"]["n"],
            s["diff"],
            s["pair"],
            s["t"],
            s["holm"],
            s["watch"],
        )
    inputs = [
        OLD / "prices.json.gz",
        OLD / "mirror.json.gz",
        *(d / f for d in [OLD, TRANSFER] for f in ["evidence.json.gz", "halts.json"]),
    ]
    hashes = {
        str(f.relative_to(HERE.parent)): hashlib.sha256(f.read_bytes()).hexdigest()
        for f in inputs
    }
    (HERE / "results.json").write_text(
        json.dumps(
            {"hashes": hashes, "groups": results},
            ensure_ascii=False,
            indent=2,
            allow_nan=False,
        )
        + "\n"
    )
    (HERE / "events.json.gz").write_bytes(
        gzip.compress(
            json.dumps(
                events, separators=(",", ":"), ensure_ascii=False, allow_nan=False
            ).encode(),
            mtime=0,
        )
    )


if __name__ == "__main__":
    run()
