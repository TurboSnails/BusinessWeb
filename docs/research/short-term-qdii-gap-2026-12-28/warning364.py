"""L-364. Gains are percentage points on the capital of one planned trade."""

import bisect
import gzip
import hashlib
import json
import sys
from pathlib import Path

import numpy as np

HERE = Path(__file__).resolve().parent
SRC = HERE.parent / "short-term-twins-2026-12-25"
sys.path.insert(0, str(SRC))
from corrected188 import Market, dates, load

FUNDS = {
    "513520": "华夏野村日经 225",
    "513000": "易方达日经 225",
    "513500": "博时标普 500",
    "159612": "国泰标普 500",
}
START = "2022-06-01"
CUT = "2025-01-01"


def signals(days, notices):
    out = {}
    for day, title, aid in notices:
        if "溢价" in title:
            i = bisect.bisect_left(days, day)
            out.setdefault(i, []).append(aid)
    return out


def can(m, c, i, side):
    if not m.p[c][i] or (c, m.days[i]) in m.closed:
        return False
    p = m.p[c][i][1]
    return p < m.limits[c][i][1] if side == "buy" else p > m.limits[c][i][0]


def gain(entry, exit_, bps=10):
    return 100 * (1 - exit_ / entry * (10000 - bps) / (10000 + bps))


def trade(m, c, i, delay=0):
    a = i + 1 + delay
    b = a + 5
    if not can(m, c, a, "buy"):
        return {
            "entry": m.days[a],
            "status": "cash",
            "gain": 0.0,
            "free": 0.0,
            "double": 0.0,
        }
    last = min(len(m.days) - 1, b + 20)
    j = next((k for k in range(b, last + 1) if can(m, c, k, "sell")), None)
    status = "sold"
    if j is None:
        status = "marked"
        j = next(k for k in range(last, a - 1, -1) if m.p[c][k])
    x, y = m.p[c][a][1], m.p[c][j][1]
    return {
        "entry": m.days[a],
        "exit": m.days[j],
        "late": j - b,
        "status": status,
        "buy": x,
        "sell": y,
        "gain": gain(x, y),
        "free": gain(x, y, 0),
        "double": gain(x, y, 20),
    }


def stats(rows):
    a = [r for r in rows if r["warning"]]
    b = [r for r in rows if not r["warning"]]
    avg = lambda r, k="gain": float(np.mean([v[k] for v in r]))
    x, y = avg(a), avg(b)
    return {
        "n": len(a),
        "control": len(b),
        "mean": x,
        "other": y,
        "diff": x - y,
        "free": avg(a, "free"),
        "double": avg(a, "double"),
        "cash": sum(r["status"] == "cash" for r in a),
        "late": sum(bool(r.get("late")) for r in a),
        "marked": sum(r["status"] == "marked" for r in rows),
        "wins": sum(r["gain"] > 0 for r in a),
        "median": float(np.median([r["gain"] for r in a])),
    }


def infer(rows, s, code):
    n = len(rows)
    u = np.array(
        [
            (r["gain"] - s["mean"]) * n / s["n"]
            if r["warning"]
            else -(r["gain"] - s["other"]) * n / s["control"]
            for r in rows
        ]
    )
    u -= u.mean()
    var = u @ u + 2 * sum((1 - j / 26) * (u[:-j] @ u[j:]) for j in range(1, 26))
    rng = np.random.default_rng(364 + int(code))
    starts = rng.integers(n, size=(9999, (n + 25) // 26))
    cs = np.r_[0, np.cumsum(np.r_[u, u[:25]])]
    sizes = np.minimum(26, n - 26 * np.arange(starts.shape[1]))
    means = (cs[starts + sizes] - cs[starts]).sum(axis=1) / n
    return {
        "t": float(n * s["diff"] / np.sqrt(var)),
        "p": (1 + int((means >= s["diff"]).sum())) / 10000,
    }


def holm(out):
    floor = 0.0
    for k, r in enumerate(sorted(out.values(), key=lambda e: e["p"])):
        floor = max(floor, min(1.0, (len(out) - k) * r["p"]))
        r["holm"] = floor


def account(a):
    end = ""
    wealth = 1.0
    picks = []
    for v in a:
        if v["date"] < end or v["status"] == "cash":
            continue
        end = v["exit"]
        wealth *= 1 - v["gain"] / 100
        picks.append(v["date"])
    return {"dates": picks, "n": len(picks), "returnPct": 100 * (wealth - 1)}


def passed(s):
    return (
        s["n"] >= 100
        and s["control"] >= 100
        and s["account"]["n"] >= 30
        and s["t"] >= 2.5
        and s["holm"] <= 0.05
        and all(v["mean"] > 0 and v["diff"] > 0 for v in [s, s["before"], s["after"]])
        and min(
            s["trim"],
            s["free"],
            s["delay"]["mean"],
            s["stress"]["mean"],
            -s["account"]["returnPct"],
        )
        > 0
        and not s["marked"]
        and not s["stress"]["marked"]
    )


def run():
    raw, mirror, notices = map(load, ["prices", "mirror", "evidence"])
    normal, stress = dates(notices, json.loads((SRC / "halts.json").read_text()))
    m = Market(raw)
    q = Market(raw, mirror)
    cal = m.days
    assert cal[-1] == "2026-11-27"
    start = cal.index(START)
    out = {}
    events = {}
    for c in FUNDS:
        assert not any(i >= start for i in m.action[c])
        ids = signals(cal, notices[c]["notices"])

        def panel(market, closed, delay=0, ids=ids, c=c):
            market.closed = closed
            return [
                dict(
                    date=cal[i],
                    warning=i in ids,
                    ann=ids.get(i, []),
                    **trade(market, c, i, delay),
                )
                for i in range(start, len(cal) - 6 - delay)
            ]

        rows = panel(m, normal)
        events[c] = rows
        a = [r for r in rows if r["warning"]]
        nav = notices[c]["nav"]
        for r in rows:
            if r["status"] == "sold" and r["entry"] in nav and r["exit"] in nav:
                r["nav"] = 100 * (nav[r["exit"]] / nav[r["entry"]] - 1)
                r["residual"] = -r["free"] - r["nav"]
        sub = [r for r in a if "nav" in r]
        s = stats(rows)
        s.update(infer(rows, s, c))
        s.update(
            before=stats([v for v in rows if v["date"] < CUT]),
            after=stats([v for v in rows if v["date"] >= CUT]),
            account=account(a),
            trim=float(np.mean(sorted(v["gain"] for v in a)[:-10])),
            stress=stats(panel(m, stress)),
            delay=stats(panel(m, normal, 1)),
            mirror=stats(panel(q, normal)),
            quoteDiff=[d for d in q.checks[c]["close_diff"] if d >= START],
            missing=[d for d in q.checks[c]["missing"] if d >= START],
            decomposition={
                "n": len(sub),
                "price": -float(np.mean([r["free"] for r in sub])),
                "nav": float(np.mean([r["nav"] for r in sub])),
                "residual": float(np.mean([r["residual"] for r in sub])),
            },
            notices=sum(len(v["ann"]) for v in a),
        )
        out[c] = s
    holm(out)
    for c, s in out.items():
        s["watch"] = passed(s)
        print(
            c,
            *(f"{s[k]:.5f}" for k in ("mean", "other", "diff", "t", "holm", "trim")),
            s["watch"],
            flush=True,
        )
    hashes = {
        f: hashlib.sha256((SRC / f).read_bytes()).hexdigest()
        for f in ["prices.json.gz", "mirror.json.gz", "evidence.json.gz", "halts.json"]
    }
    (HERE / "results.json").write_text(
        json.dumps(
            {"inputs": hashes, "funds": out},
            indent=2,
            ensure_ascii=False,
            allow_nan=False,
        )
        + "\n"
    )
    (HERE / "events.json.gz").write_bytes(
        gzip.compress(
            json.dumps(events, allow_nan=False, separators=(",", ":")).encode(), mtime=0
        )
    )


if __name__ == "__main__":
    run()
