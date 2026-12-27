"""Tết. Local calendar, no prices from other sessions substituted."""

import gzip
import itertools
import json
from bisect import bisect_left
from datetime import date
from math import comb
from statistics import mean, median

import numpy as np

from fetch311 import HERE, PAIRS, TAPE

CN = HERE.parent / "short-term-cny-cross-2026-12-25/results.json"
CAL = HERE.parent / "calendar-cn-2026-11-30/inputs.json"
BUY = 0.0015
SELL = 0.0025


def days(a, b):
    return (date.fromisoformat(b) - date.fromisoformat(a)).days


def fmt(path, data):
    path.write_text(json.dumps(data, allow_nan=False, indent=2) + "\n")


def ok(r, strict):
    if not r:
        return False
    o, h, l, c, v = r
    return min(o, c, v) > 0 and (not strict or 0 < l <= min(o, c) <= max(o, c) <= h)


def trade(pair, cal, j, strict):
    if j < 0 or j + 6 >= len(cal):
        return None
    ds = cal[j : j + 7]
    if any(not ok(q.get(d), strict) for q in pair for d in ds):
        return None

    def leg(q):
        bars = [q[d] for d in ds]
        c = [r[3] for r in bars]
        return {
            "start": c[0],
            "end": c[-1],
            "gross": c[-1] / c[0] - 1,
            "dd": min(p / max(c[: i + 1]) - 1 for i, p in enumerate(c)),
            "segments": [c[3] / c[0] - 1, bars[4][0] / c[3] - 1, c[6] / bars[4][0] - 1],
            "volume": [bars[0][4], bars[-1][4]],
        }

    b, m = map(leg, pair)

    def net(x):
        return (1 + m["gross"]) * ((1 - x * SELL) / (1 + x * BUY)) ** 2 - 1 - b["gross"]

    return {
        "start": ds[0],
        "end": ds[-1],
        "base": b,
        "mid": m,
        "net": net(1),
        "double": net(2),
        "gross": net(0),
        "segments": [x - y for x, y in zip(m["segments"], b["segments"], strict=True)],
    }


def delayed(pair, ds, j, strict):
    p = ds[j + 1 : j + 8]
    if len(p) < 7 or not all(ok(q.get(d), strict) for q in pair for d in p):
        return None
    b, m = [q[p[-1]][0] / q[p[0]][0] for q in pair]
    return m * ((1 - SELL) / (1 + BUY)) ** 2 - b


def calendar(tape):
    live = lambda a: sorted(
        d for d, q in tape[a]["VNINDEX"]["bars"].items() if q[4] > 0
    )
    cal = live("vc")
    assert cal == live("vp")
    assert set(tape["vc"]["VNINDEX"]["bars"]) - set(cal) == {"2018-01-23", "2018-01-24"}
    return cal


def annual(k, a, cal, tape, cn):
    y = a[:4]
    ds = [d for d in cal if d.startswith(y)]
    q1 = [d for d in ds if d[5:7] <= "03"]
    j = bisect_left(q1, a) - 4
    span = days(ds[j + 3], ds[j + 4])
    assert ds[j + 3] < a < ds[j + 4] and span == max(
        days(u, v) for u, v in itertools.pairwise(q1)
    )
    pair = [tape["vc"][sym]["bars"] for sym in PAIRS[k]]
    strict = k == "fund"
    r = trade(pair, q1, j, strict)
    assert r is not None
    r.update(
        anchor=a,
        days=ds[j : j + 7],
        span=span,
        strict=trade(pair, q1, j, True) is not None,
        delayed=delayed(pair, q1, j, strict),
    )
    controls = {
        str(i - j): w["net"]
        for i in range(len(q1) - 6)
        if abs(i - j) > 6 and (w := trade(pair, q1, i, strict))
    }
    h = bisect_left(ds, y + "-04-30") - 4
    holiday = trade(pair, ds, h, strict)
    r.update(
        controls=controls,
        quarter=mean(controls.values()),
        nearby=mean([controls["-7"], controls["7"]])
        if {"-7", "7"} <= controls.keys()
        else None,
        holiday=holiday,
        holidayGap=days(ds[h + 3], ds[h + 4]),
    )
    r["feeds"] = {}
    for api in ["vp", "dn"]:
        if not all(sym in tape[api] for sym in PAIRS[k]):
            continue
        alt = [tape[api][sym]["bars"] for sym in PAIRS[k]]
        check = trade(alt, q1, j, strict)
        r["feeds"][api] = check
    if strict:
        r["participation"] = [
            1e7 / (q[d][3] * q[d][4]) for d in [ds[j], ds[j + 6]] for q in pair
        ]
    other = cn[y]
    r["china"] = {
        "gross": other["gross"],
        "span": days(other["last"], other["resume"]),
        "start": other["start"],
        "end": other["end"],
    }
    return r


def stats(rows, split):
    def avg(xs):
        keep = [x for x in xs if x is not None]
        return mean(keep) if keep else None

    n = len(rows)
    net = [r["net"] for r in rows]
    wins = sum(v > 0 for v in net)
    p = sum(comb(n, j) for j in range(wins, n + 1)) / 2**n
    rng = np.random.default_rng(311)
    boot = rng.choice(net, size=(100000, n)).mean(axis=1)
    null = sum(rng.choice(list(r["controls"].values()), size=100000) for r in rows) / n
    close = [r for r in rows if abs(r["china"]["span"] - r["span"]) <= 1]
    alt = {}
    for source in rows[0]["feeds"]:
        overlap = [r for r in rows if r["feeds"][source]]
        alt[source] = {
            "n": len(overlap),
            "main": avg(r["net"] for r in overlap),
            "other": avg(r["feeds"][source]["net"] for r in overlap),
        }
    return dict(
        n=n,
        wins=wins,
        sign=p,
        ci=np.quantile(boot, [0.025, 0.975]).tolist(),
        randomQ=float((1 + sum(null >= mean(net))) / 100001),
        median=median(net),
        worst=min(net),
        trim=mean(sorted(net)[:-2]),
        early=avg(r["net"] for r in rows if r["anchor"][:4] < split),
        later=avg(r["net"] for r in rows if r["anchor"][:4] >= split),
        strict=avg(r["net"] for r in rows if r["strict"]),
        strictN=sum(r["strict"] for r in rows),
        segments=[mean(r["segments"][i] for r in rows) for i in range(3)],
        dd=min(r["mid"]["dd"] for r in rows),
        holiday=avg(r["holiday"]["net"] for r in rows if r["holiday"]),
        vsHoliday=avg(r["net"] - r["holiday"]["net"] for r in rows if r["holiday"]),
        holidayN=sum(r["holiday"] is not None for r in rows),
        vsQ=mean(r["net"] - r["quarter"] for r in rows),
        vsNear=avg(r["net"] - r["nearby"] for r in rows if r["nearby"] is not None),
        sameLength={
            "n": len(close),
            "vn": avg(r["gross"] for r in close),
            "cn": avg(r["china"]["gross"] for r in close),
        },
        cn=mean(r["china"]["gross"] for r in rows),
        feeds=alt,
        **{
            s: avg(r[s] for r in rows)
            for s in ["net", "gross", "double", "delayed", "quarter", "nearby"]
        },
    )


def main():
    z = json.loads(gzip.decompress(TAPE.read_bytes()))
    cal = calendar(z)
    anchors = json.loads(CAL.read_text())["cny"]["dates"]
    cn = {r["cny"][:4]: r for r in json.loads(CN.read_text())["510500"]["rows"]}
    result = {}
    for k, start, split in [("index", "2016", "2021"), ("fund", "2023", "2025")]:
        rows = [annual(k, a, cal, z, cn) for a in anchors if start <= a < "2027"]
        assert len(rows) == 2027 - int(start)
        summary = stats(rows, split)
        result[k] = {"stats": summary, "rows": rows}
    best = 0
    for rank, k in enumerate(sorted(result, key=lambda k: result[k]["stats"]["sign"])):
        s = result[k]["stats"]
        best = min(1.0, max(best, s["sign"] * (2 - rank)))
        s.update(
            holm=best,
            watch=bool(
                s["n"] >= 12
                and best <= 0.05
                and s["ci"][0] > 0
                and min(
                    s[v]
                    for v in ["early", "later", "double", "delayed", "trim", "vsNear"]
                )
                > 0
            ),
        )
        print(k, s)
    fmt(HERE / "results.json", result)


if __name__ == "__main__":
    main()
