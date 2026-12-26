"""USDA dates and price discovery in 159985. Session returns in basis points."""

import csv
import itertools
import json
import math
from bisect import bisect_left
from collections import Counter
from datetime import date
from statistics import mean

import numpy as np
from source274 import ROOT, read, save

NAMES = ["W+", "W-", "++", "+-", "-+", "--"]
B = 19999


def calendar():
    with (ROOT / "wasde.csv").open() as f:
        rows = list(csv.reader(f))[1:]
    return {
        date(int(y), m, int(d)).isoformat()
        for y, *parts in rows
        for m, d in enumerate(parts, 1)
        if d
    }


def choice(days, p, d):
    return days[bisect_left(days, p) : bisect_left(days, d)]


def sign(x):
    return "+" if x > 0 else "-" if x < 0 else "0"


def group(w, sm, s):
    if not sm:
        return ""
    if w:
        return "W" + sign(sm)
    return sign(sm) + sign(s) if s else ""


def compare(r, k):
    if k.startswith("W"):
        return r["status"] == "use" and not r["report"] and sign(r["sm"]) == k[1]
    return r["key"] in NAMES[2:] and r["key"] != k


def ret(a, b, fee=0, tick=0):
    return ((b - tick) * (10000 - fee) / ((a + tick) * (10000 + fee)) - 1) * 10000


def state(p, o, c, v):
    if o <= 0 or not v or o * 1000 >= 1095 * p:
        return "miss"
    if c * 1000 <= 905 * p:
        return "risk"
    return "ok"


def panel(data, events):
    days = data["days"]
    us = sorted(data["S"].keys() | data["SM"].keys())
    assert days == sorted(set(days))
    out = []
    for p, d in itertools.pairwise(days):
        u = choice(us, p, d)
        prev = data["daily"][p][3]
        o, h, l, c, v = data["daily"][d]
        tx = data["tx"][d]
        hour = [
            data["hour"].get(d + " " + z + ":00")
            for z in ["10:30", "11:30", "14:00", "15:00"]
        ]
        valid = all(hour)
        late = hour[1][0] if d >= "2022-09-01" and hour[1] and hour[1][4] > 0 else None
        hcheck = valid and [
            hour[0][0],
            max(t[1] for t in hour),
            min(t[2] for t in hour),
            hour[-1][3],
        ] == [o, h, l, c]
        status = "none" if not u else "multiple" if len(u) > 1 else "use"
        r = {
            "d": d,
            "p": p,
            "us": u,
            "key": "",
            "status": status,
            "report": bool(set(u) & events),
            "prev": prev,
            "o": o,
            "c": c,
            "v": v,
            "late": late,
            "hourOK": hcheck,
            "txOK": tx == [o, h, l, c],
            "txOC": tx[0] == o and tx[3] == c,
            "fill": state(prev, o, c, v),
            "gap": ret(prev, o),
            "intraday": ret(o, c),
            "nextday": False,
        }
        out.append(r)
        if status != "use":
            continue
        t = u[0]
        prices = [data[s].get(t) for s in ("SM", "S")]
        if not prev or any(not q or min(q[0], q[3]) <= 0 for q in prices):
            r["status"] = "missing"
            continue
        sm, s = [ret(row[0], row[3]) for row in prices]
        r.update(
            sm=sm,
            s=s,
            key=group(r["report"], sm, s),
            nextday=(date.fromisoformat(d) - date.fromisoformat(t)).days == 1,
        )
    return out


def order(r, mode):
    o = r["late"] if mode == "late" else r["o"]
    f = state(r["prev"], o, r["c"], r["v"])
    if f == "miss":
        return 0, 0
    if not r["c"] or (mode == "loss" and f == "risk"):
        return -10000, -10000
    return ret(o, r["c"], 10 if mode == "double" else 5, int(mode == "tick")), ret(
        o, r["c"]
    )


def account(a):
    cash = peak = 10**13  # 1/10000000 CNY
    dd = volume = 0
    fills = 0
    log = []
    for r in a:
        # price in mills * 100 shares * 1.1 * 1.0005 = price * 0.110055 CNY
        qty = cash * 10 // (r["prev"] * 11005500) * 100 if r["fill"] != "miss" else 0
        assert qty * r["o"] * 10005 <= cash
        if qty:
            fills += 1
            volume = max(volume, qty / r["v"])
            cash += qty * (r["c"] * 9995 - r["o"] * 10005)
        peak = max(cash, peak)
        dd = min(dd, cash / peak - 1)
        log.append([r["d"], qty, cash / 10000000])
    years = (date(2026, 11, 27) - date(2020, 1, 2)).days / 365.25
    return {
        "cash": cash / 10000000,
        "annual": (cash / 10**13) ** (1 / years) - 1,
        "dd": dd,
        "fills": fills,
        "volume": volume,
        "log": log,
    }


def resample(u):
    n = len(u)
    starts = np.random.default_rng(274).integers(n, size=(B, math.ceil(n / 11)))

    def blocks(size):
        return sum(np.roll(u, -j, axis=0) for j in range(size))

    a = blocks(11)
    dist = blocks((n - 1) % 11 + 1)[starts[:, -1]]
    for j in range(starts.shape[1] - 1):
        dist += a[starts[:, j]]
    return dist


def test(rows, k):
    u = np.zeros((len(rows), 2))
    mask = np.array([[r["key"] == k, compare(r, k)] for r in rows])
    vals = np.array([order(r, "base") for r in rows])
    av = (vals * mask).sum(0) / mask.sum(0)
    u = (vals - av) * mask / mask.sum(0)
    u[:, 1] = u[:, 0] - u[:, 1]
    assert abs(u.sum(0)).max() < 1e-7
    dist = resample(u)
    lrv = (u * u).sum(0) + 2 * sum(
        (1 - j / 11) * (u[j:] * u[:-j]).sum(0) for j in range(1, 11)
    )
    result = {}
    for j, (name, value) in enumerate(
        zip(["net", "delta"], [av[0], av[0] - av[1]], strict=True)
    ):
        result[name] = {
            "t": float(value / math.sqrt(lrv[j])),
            "ci": (value + np.quantile(dist[:, j], [0.025, 0.975])).tolist(),
            "p": (1 + int(np.count_nonzero(dist[:, j] >= value - 1e-9))) / (B + 1),
        }
    result["p"] = max(result[k]["p"] for k in ("net", "delta"))
    return result


def stress(a, b, mode):
    def include(r):
        if mode == "early":
            return r["d"] < "2024"
        if mode == "recent":
            return r["d"] >= "2024"
        if mode == "next":
            return r["nextday"]
        if mode == "late":
            return bool(r["late"])
        return True

    picks = [order(r, mode)[0] for r in a if include(r)]
    controls = [order(r, mode)[1] for r in b if include(r)]
    if mode == "trim":
        picks = sorted(picks)[:-5]
    return {
        "n": len(picks),
        "nc": len(controls),
        "net": mean(picks),
        "control": mean(controls),
        "delta": mean(picks) - mean(controls),
    }


def analyze(rows, k):
    a = [r for r in rows if r["key"] == k]
    b = [r for r in rows if compare(r, k)]
    scenarios = {
        m: stress(a, b, m)
        for m in [
            "base",
            "early",
            "recent",
            "trim",
            "double",
            "tick",
            "next",
            "late",
            "loss",
        ]
    }
    return {
        "scenarios": scenarios,
        "stats": test(rows, k),
        "book": account(a),
        "risk": sum(r["fill"] == "risk" for r in a),
        "gap": mean(r["gap"] for r in a),
        "intraday": mean(r["intraday"] for r in a),
        "win": mean(int(order(r, "base")[0] > 0) for r in a),
    }


def holm(ps):
    out = {}
    last = 0
    for i, k in enumerate(sorted(ps, key=ps.get)):
        last = max(last, min(1, ps[k] * (len(ps) - i)))
        out[k] = last
    return out


def decide(k, z):
    s = z["scenarios"]
    a = s["base"]
    return {
        "sample": a["n"] >= (25 if k[0] == "W" else 100) and a["nc"] >= 100,
        "size": min(a["net"], a["delta"]) >= 5,
        "t": min(z["stats"][m]["t"] for m in ["net", "delta"]) >= 3,
        "holm": z["holm"] <= 0.05,
        "execution": z["book"]["cash"] > 1000000
        and not z["risk"]
        and z["book"]["fills"] >= 0.95 * a["n"],
        "stress": all(min(v["net"], v["delta"]) > 0 for v in s.values())
        and s["late"]["n"] >= 12,
    }


def main():
    data = read(ROOT / "quotes.json.gz")
    events = calendar()
    rows = panel(data, events)
    assert not events - set(data["SM"])
    qc = {
        "days": len(rows),
        "states": dict(Counter(r["status"] for r in rows)),
        "report": len(events),
        "excluded": [r["d"] for r in rows if r["report"] and r["status"] != "use"],
        "txOHLC": sum(not r["txOK"] for r in rows),
        "txOC": sum(not r["txOC"] for r in rows),
        "hour": sum(bool(r["late"]) for r in rows),
        "hourDiff": sum(not r["hourOK"] for r in rows if r["late"]),
        "fill": dict(Counter(r["fill"] for r in rows)),
        "flat": sum(r["status"] == "use" and not r["key"] for r in rows),
    }
    for report in [True, False]:
        group_rows = [r for r in rows if r["status"] == "use" and r["report"] == report]
        qc["W" if report else "normal"] = dict(
            n=len(group_rows),
            **{
                key: mean(abs(r[key]) for r in group_rows)
                for key in ["sm", "s", "gap", "intraday"]
            },
        )
    print(qc)
    result = {k: analyze(rows, k) for k in NAMES}
    adj = holm({k: z["stats"]["p"] for k, z in result.items()})
    for k, z in result.items():
        z["holm"] = adj[k]
        z["gates"] = decide(k, z)
        z["observe"] = all(z["gates"].values())
        print(k, z["scenarios"]["base"], z["stats"], z["holm"], z["observe"])
    save(
        "trades.json.gz",
        {
            "rows": rows,
            "accounts": {k: z["book"].pop("log") for k, z in result.items()},
        },
    )
    (ROOT / "results.json").write_text(
        json.dumps({"qc": qc, "rules": result}, allow_nan=False, indent=1) + "\n"
    )


if __name__ == "__main__":
    main()
