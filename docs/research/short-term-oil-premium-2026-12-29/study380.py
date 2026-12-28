"""Two decisions on one information set. Money in the account is integer 1e-7 yuan."""

import gzip
import json
import math
import sys
from pathlib import Path
from statistics import mean
from types import SimpleNamespace

import numpy as np

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.with_name("short-term-qdii-concentration-2026-12-29")))
import study379 as audit

prior = audit.prior
lib = prior.lib
base = prior.base
FUNDS = ("501018", "160723", "161129")
CUT = "2023"
UNIT = 10_000_000
CAP = 100000 * UNIT


def inputs():
    bars = lib.read(HERE, "prices")
    mirror = lib.read(HERE, "mirror")
    ev = lib.read(HERE, "evidence")
    halts = json.loads((HERE / "halts.json").read_text())
    assert all(v["tag"] in ("morning", "to_close", "other") for v in halts.values())
    normal, strict = base.dates(ev, halts)
    days = [
        r[0]
        for r in lib.read(lib.OLD, "prices")["510300"]["rows"]
        if r[0] >= "2018-01-02"
    ]
    assert len(days) == 2160 and days[-1] == "2026-11-27"
    m = SimpleNamespace(
        days=days,
        p={},
        limits={},
        normal=normal,
        strict=strict,
        closed=normal,
        closes={},
        nav={},
    )
    for c in FUNDS:
        assert not bars[c]["actions"]["dividends"] and not bars[c]["actions"]["splits"]
        prices = {r[0]: r[2] for r in bars[c]["rows"] if float(r[5]) > 0}
        second = mirror[c]["rows"]
        last = lib.milli(prices["2017-12-29"])
        m.p[c] = []
        m.limits[c] = []
        for day in days:
            assert (day in prices) == (day in second)
            p = lib.milli(prices[day]) if day in prices else None
            if p:
                assert p == lib.milli(second[day][1])
            m.limits[c].append(((last * 9 + 5) // 10, (last * 11 + 5) // 10))
            m.p[c].append((None, p) if p else None)
            if p:
                last = p
        m.closes[c] = prices
        m.nav[c] = ev[c]["nav"]
    return m


def signals(m, c, lag):
    return [None] * lag + [
        prior.signal(c, d, m.closes[c].get(d), m.nav[c].get(d))[1]
        for d in m.days[:-lag]
    ]


def events(m, c):
    rows = []
    high = signals(m, c, 3)
    older = signals(m, c, 5)
    for i in range(3, len(m.days) - 6):
        m.closed = m.normal
        v = base.trade(m, c, i)
        m.closed = m.strict
        pressure = base.trade(m, c, i)
        v.update(
            date=m.days[i],
            high=high[i],
            warning=False,
            older=older[i],
            strict=pressure["gain"],
            strictStatus=pressure["status"],
        )
        rows.append(v)
    m.closed = m.normal
    return rows


def bootstrap(x, stat, seed):
    n = len(x)
    u = np.asarray(x, dtype=float)
    u -= u.mean()
    v = u @ u + 2 * sum((1 - j / 26) * (u[:-j] @ u[j:]) for j in range(1, 26))
    if v <= 0:
        return {"t": None, "p": 1.0}
    rng = np.random.default_rng(seed)
    starts = rng.integers(n, size=(9999, math.ceil(n / 26)))
    ends = starts + np.minimum(26, n - 26 * np.arange(starts.shape[1]))
    sums = np.r_[0.0, np.cumsum(np.r_[u, u[:25]])]
    boot = (sums[ends] - sums[starts]).sum(axis=1) / n
    return {
        "t": float(stat * n / math.sqrt(v)),
        "p": float((1 + (boot >= stat).sum()) / 10000),
    }


def summary_a(m, c, rows):
    a = prior.assessment(c, rows)
    a["before"] = prior.contrast([r for r in rows if r["date"] < CUT])
    a["after"] = prior.contrast([r for r in rows if r["date"] >= CUT])
    del a["avg"], a["groups"]
    for phase in a["phases"]:
        for key in ["notice", "delta", "w"]:
            del phase[key]
    a["hold"] = audit.timing378.decompose(rows, a["phases"], c)
    a["double"] = mean(r["double"] for r in rows if r["high"])
    a["purge"] = audit.scan(rows, m.days[3:], 20)["minima"]
    a["unknown"] = sum(r["high"] is None for r in rows)
    a["cash"] = sum(r["status"] == "cash" for r in rows if r["high"])
    a["lateExit"] = sum(bool(r.get("late")) for r in rows if r["high"])
    nav = m.nav[c]
    matched = [
        r
        for r in rows
        if r["high"]
        and r["status"] == "sold"
        and r["entry"] in nav
        and r["exit"] in nav
    ]
    a["matched"] = {
        "n": len(matched),
        "free": mean(r["free"] for r in matched),
        "nav": mean(100 * (1 - nav[r["exit"]] / nav[r["entry"]]) for r in matched),
    }
    # All decisions on t use t-3 data. Quantify the price component only ex post.
    return a


def value_series(m, c, lag=3, fee=10, strict=False):
    flags = signals(m, c, lag)
    m.closed = m.strict if strict else m.normal
    px = m.p[c][0][1]
    shares = start = CAP // (px * 10000 * 100) * 100
    money = idle = CAP - start * px * 10000
    target = True
    out = []
    for j, day in enumerate(m.days):
        if j and flags[j - 1] is not None:
            target = not flags[j - 1]
        if m.p[c][j]:
            px = m.p[c][j][1]
        action = "hold"
        if bool(shares) != target:
            side = "buy" if target else "sell"
            if not base.can(m, c, j, side):
                action = "blocked"
            elif target:
                shares = money // (100 * px * (10000 + fee)) * 100
                assert shares > 0
                money -= shares * px * (10000 + fee)
                action = side
            else:
                money += shares * px * (10000 - fee)
                shares = 0
                action = side
        assert money >= 0
        out.append(
            {
                "day": day,
                "px": px,
                "high": flags[j],
                "target": target,
                "action": action,
                "units": shares,
                "cash": money / UNIT,
                "value": (money + shares * px * 10000) / UNIT,
                "hold": (idle + start * px * 10000) / UNIT,
            }
        )
    m.closed = m.normal
    return out


def drawdown(v):
    x = np.array(v)
    return float(100 * (x / np.maximum.accumulate(x) - 1).min())


def summary_b(m, c, v):
    daily = v[1:]
    delta = [
        math.log(b["value"] / a["value"]) - math.log(b["hold"] / a["hold"])
        for a, b in zip(v, daily)
    ]
    exposure = [1 - r["cash"] / r["value"] for r in v[:-1]]
    years = {}
    for yr in sorted({r["day"][:4] for r in daily}):
        ids = [i for i, r in enumerate(daily) if r["day"].startswith(yr)]
        years[yr] = {
            "log": 100 * sum(delta[i] for i in ids),
            "exposure": mean(exposure[i] for i in ids),
        }
    equal = 100000
    frac = 100000
    for i, r in enumerate(daily):
        move = r["px"] / v[i]["px"] - 1
        equal *= 1 + years[r["day"][:4]]["exposure"] * move
        if v[i]["units"]:
            frac *= 1 + move
        if r["action"] == "sell":
            frac *= 0.999
        if r["action"] == "buy":
            frac /= 1.001
    span = len(daily) / 252
    last = v[-1]
    b = bootstrap(delta, mean(delta), 1000380 + int(c))
    b.update(
        value=last["value"],
        hold=last["hold"],
        matched=equal,
        fractional=frac,
        years=years,
        exposure=mean(exposure),
        bp=10000 * mean(delta),
        rounds=sum(r["action"] == "buy" for r in daily),
        blocked=sum(r["action"] == "blocked" for r in daily),
        open=not last["units"] or not last["target"],
        worstYearDrop=sum(delta) * 100 - max(x["log"] for x in years.values()),
        trim=100 * sum(sorted(delta)[:-10]),
        before=100
        * sum(x for x, r in zip(delta, daily, strict=True) if r["day"] < CUT),
        after=100
        * sum(x for x, r in zip(delta, daily, strict=True) if r["day"] >= CUT),
    )
    for key in ["value", "hold"]:
        b[key + "Drawdown"] = drawdown([r[key] for r in v])
        b[key + "Annual"] = 100 * ((last[key] / 100000) ** (1 / span) - 1)
    for label, opts in [
        ("double", {"fee": 20}),
        ("strict", {"strict": True}),
        ("late", {"lag": 5}),
    ]:
        last = value_series(m, c, **opts)[-1]
        b[label] = last["value"] - last["hold"]
    return b


def decision_a(s):
    # prior.passed uses the pre-specified before/after entries, overwritten above.
    return (
        prior.passed(s)
        and s["double"] > 0
        and all(v[k] > 0 for k, v in s["purge"].items())
    )


def decision_b(s):
    return bool(
        s["rounds"] >= 30
        and not s["open"]
        and s["value"] > max(s["hold"], 100000, s["matched"])
        and (s["t"] or 0) >= 2.5
        and s["holm"] <= 0.05
        and min(
            s[k]
            for k in [
                "trim",
                "before",
                "after",
                "double",
                "late",
                "strict",
                "worstYearDrop",
            ]
        )
        > 0
    )


def run():
    m = inputs()
    results = {}
    daily = {}
    trades = {}
    for c in FUNDS:
        trades[c] = events(m, c)
        daily[c] = value_series(m, c)
        results[c] = {"A": summary_a(m, c, trades[c]), "B": summary_b(m, c, daily[c])}
    base.holm({c + k: v for c, x in results.items() for k, v in x.items()})
    for c, x in results.items():
        for key, decide in [("A", decision_a), ("B", decision_b)]:
            x[key]["watch"] = decide(x[key])
            print(c, key, x[key]["t"], x[key]["holm"], x[key]["watch"])
    for name, data in [("events", trades), ("daily", daily)]:
        (HERE / (name + ".json.gz")).write_bytes(
            gzip.compress(
                json.dumps(data, separators=(",", ":"), allow_nan=False).encode(),
                mtime=0,
            )
        )
    (HERE / "results.json").write_text(
        json.dumps(results, indent=2, allow_nan=False) + "\n"
    )


if __name__ == "__main__":
    run()
