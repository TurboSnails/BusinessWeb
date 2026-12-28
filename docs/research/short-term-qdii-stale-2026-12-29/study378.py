"""L-378. A stale aligned close/NAV signal, separate from the warning filter."""

import gzip
import json
import math
import sys
from decimal import Decimal as D
from pathlib import Path
from statistics import mean

import numpy as np

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.with_name("short-term-qdii-transfer-2026-12-28")))
import transfer365 as lib

base = lib.base
FUNDS = base.FUNDS | lib.FUNDS
ROOTS = [lib.OLD, lib.HERE]


def raw(name):
    return lib.read(ROOTS[0], name) | lib.read(ROOTS[1], name)


def signal(code, day, price, nav):
    if price is None or nav is None:
        return None, None
    factor = 4 if code == "159941" and day == "2022-07-04" else 1
    ref = D(str(nav)) * factor
    assert ref > 0
    ratio = D(str(price)) / ref
    return float((ratio - 1) * 100), ratio >= D("1.03")


def group(rows):
    return {"n": len(rows), "gain": mean(r["gain"] for r in rows) if rows else None}


def contrast(rows):
    a = group([r for r in rows if r["high"]])
    b = group([r for r in rows if r["high"] is False])
    diff = a["gain"] - b["gain"] if min(a["n"], b["n"]) else None
    return {"high": a, "rest": b, "diff": diff}


def infer(c, rows, s):
    if s["diff"] is None:
        return {"t": None, "p": 1.0}
    n = len(rows)

    def influence(r):
        if r["high"] is None:
            return 0.0
        k = s["high"] if r["high"] else s["rest"]
        return (1 if r["high"] else -1) * (r["gain"] - k["gain"]) * n / k["n"]

    u = np.array(list(map(influence, rows)))
    u -= u.mean()
    var = u @ u + 2 * sum((1 - j / 26) * (u[j:] @ u[:-j]) for j in range(1, 26))
    if var <= 0:
        return {"t": None, "p": 1.0}
    rng = np.random.default_rng(378 + int(c))
    starts = rng.integers(n, size=(9999, math.ceil(n / 26)))
    stops = starts + np.minimum(26, n - 26 * np.arange(starts.shape[1]))
    cs = np.r_[0.0, np.cumsum(np.r_[u, u[:25]])]
    boot = (cs[stops] - cs[starts]).sum(axis=1) / n
    return {
        "t": float(n * s["diff"] / np.sqrt(var)),
        "p": (1 + int((boot >= s["diff"]).sum())) / 10000,
    }


def phases(rows):
    out = []
    for j in range(6):
        full = rule = notice = 1.0
        n = h = w = 0
        end = ""
        marked = False
        for r in rows[j::6]:
            if r["date"] < end or r["status"] == "cash":
                continue
            end = r["exit"]
            n += 1
            f = 1 - r["gain"] / 100
            full *= f
            if r["high"]:
                h += 1
            else:
                rule *= f
            if r["warning"]:
                w += 1
            else:
                notice *= f
            if r["status"] == "marked":
                marked = True
                break
        out.append(
            {
                "start": rows[j]["date"],
                "n": n,
                "h": h,
                "w": w,
                "marked": marked,
                "base": 100 * (full - 1),
                "rule": 100 * (rule - 1),
                "notice": 100 * (notice - 1),
                "delta": 100 * (rule - notice),
            }
        )
    return out


def classify(r):
    if r["high"] is None:
        return "missing"
    if r["high"]:
        return "both" if r["warning"] else "old"
    return "notice" if r["warning"] else "none"


def assessment(c, rows):
    s = contrast(rows)
    high = [r for r in rows if r["high"]]
    s.update(infer(c, rows, s))
    s["before"] = contrast([r for r in rows if r["date"] < "2025-01-01"])
    s["after"] = contrast([r for r in rows if r["date"] >= "2025-01-01"])
    s["groups"] = {
        k: group([r for r in rows if classify(r) == k])
        for k in ("both", "old", "notice", "none", "missing")
    }
    s["avg"] = mean(
        (int(bool(r["high"])) - int(r["warning"])) * r["gain"] for r in rows
    )
    s["account"] = base.account(high)
    s["phases"] = phases(rows)
    s["trim"] = mean(sorted(r["gain"] for r in high)[:-10]) if len(high) > 10 else None
    s["free"] = mean(r["free"] for r in high) if high else None
    s["strict"] = mean(r["strict"] for r in high) if high else None
    s["late"] = group([r for r in rows if r["older"]])
    s["marked"] = sum(r["status"] == "marked" for r in rows)
    s["unresolved"] = sum(r["strictStatus"] == "marked" for r in rows)
    s["missed"] = sum(r["gain"] < 0 for r in high)
    s["positive"] = sum(r["gain"] > 0 for r in high)
    return s


def passed(s):
    checks = [
        s["diff"],
        s["high"]["gain"],
        s["trim"],
        s["free"],
        s["late"]["gain"],
        s["strict"],
        -s["account"]["returnPct"],
    ]
    for name in ("before", "after"):
        checks.extend([s[name]["diff"], s[name]["high"]["gain"]])
    return bool(
        min(s["high"]["n"], s["rest"]["n"]) >= 100
        and s["account"]["n"] >= 30
        and (s["t"] or 0) >= 2.5
        and s["holm"] <= 0.05
        and all(x is not None and x > 0 for x in checks)
        and not s["marked"]
        and not s["unresolved"]
    )


def build():
    prices = raw("prices")
    evidence = raw("evidence")
    days = [r[0] for r in prices["510300"]["rows"] if r[0] >= "2022-06-01"]
    assert days[-1] == "2026-11-27"
    events = lib.read(base.HERE, "events") | lib.read(lib.HERE, "events")
    old = base.Market(lib.read(lib.OLD, "prices"))
    new = lib.market(["2022-05-31", *days], prices)
    out = {}
    for c in FUNDS:
        folder = lib.OLD if c in base.FUNDS else lib.HERE
        blocked = base.dates(evidence, json.loads((folder / "halts.json").read_text()))[
            1
        ]
        m = old if c in base.FUNDS else new
        m.closed = blocked
        nav = evidence[c]["nav"]
        close = {r[0]: r[2] for r in prices[c]["rows"]}
        rows = []
        for i in range(3, len(days) - 6):
            d = days[i]
            v = dict(events[c][i])
            assert v["date"] == d and v["entry"] == days[i + 1]
            if c in base.FUNDS:
                strict = base.trade(old, c, old.days.index(d))
            else:
                strict = base.trade(new, c, i + 1)
                if strict["status"] != "cash":
                    factor = lib.split(c, strict["entry"], strict["exit"])
                    strict["gain"] = base.gain(strict["buy"], strict["sell"] * factor)
            day = days[i - 3]
            premium, high = signal(c, day, close.get(day), nav.get(day))
            older = (
                signal(c, days[i - 5], close.get(days[i - 5]), nav.get(days[i - 5]))[1]
                if i >= 5
                else None
            )
            v.update(
                source=day,
                close=close.get(day),
                unit=nav.get(day),
                premium=premium,
                high=high,
                older=older,
                strict=strict["gain"],
                strictStatus=strict["status"],
            )
            rows.append(v)
        out[c] = rows
    return out


if __name__ == "__main__":
    events = build()
    tests = {c: assessment(c, rows) for c, rows in events.items()}
    base.holm(tests)
    for c, s in tests.items():
        s["watch"] = passed(s)
        print(c, s["high"], s["diff"], s["t"], s["holm"], s["watch"])
    (HERE / "events.json.gz").write_bytes(
        gzip.compress(
            json.dumps(
                events, ensure_ascii=False, allow_nan=False, separators=(",", ":")
            ).encode(),
            mtime=0,
        )
    )
    (HERE / "results.json").write_text(
        json.dumps(tests, indent=2, allow_nan=False) + "\n"
    )
