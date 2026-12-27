"""Paired repos. A rate of 1500 means 1.500% p.a. All cash values in fen."""

import gzip
import json
from bisect import bisect_left
from collections import Counter, defaultdict
from datetime import date, timedelta
from decimal import Decimal
from itertools import product

import numpy as np

from source281 import END, HERE, START, save

MKT = "HS"
KEYS = [m + str(n) for m, n in product(MKT, range(1, 5))]
LABELS = [m + j for m, j in product(MKT, "GN234")]
REPO = HERE.parent / "short-term-repo-2026-12-25"
CLOCK = HERE.parent / "short-term-repo-clock-2026-12-26"


def load(p):
    with gzip.open(p) as f:
        return json.load(f)


def amt(q, d, n, fee=100):
    # 100,000 yuan, annual rate in thousandths of one percentage point
    return (q * d * 100 + 182) // 365 - fee * n


def rate(x):
    r = Decimal(x) * 1000
    assert r == int(r)
    return int(r)


def group(rows):
    g = defaultdict(dict)
    seen = set()
    for stamp, o, c, h, l, v in rows:
        d, t = stamp[:10], stamp[11:16]
        if not START <= d <= END:
            continue
        assert (d, t) not in seen
        seen.add((d, t))
        o, c, h, l = map(rate, [o, c, h, l])
        if 0 < l <= min(o, c) <= max(o, c) <= h and int(Decimal(v)) > 0:
            g[d][t] = (o, c, h, l, int(Decimal(v)))
    return dict(g)


def times(ds, i, n):
    first = ds[i + 1]
    due = (date.fromisoformat(ds[i]) + timedelta(days=n)).isoformat()
    j = bisect_left(ds, due)
    u, w = ds[j : j + 2]
    return u, w, (date.fromisoformat(w) - date.fromisoformat(first)).days


def days_and_bars():
    a = load(HERE / "quotes.json.gz")
    recent = load(CLOCK / "bars.json.gz")
    extra = load(CLOCK / "extra.json.gz")
    daily = load(REPO / "rates.json.gz")
    qq = load(REPO / "third.json.gz")
    ds = [r[0] for r in daily["em_H1"]["rows"] if r[0] >= START]
    assert (
        ds == sorted(set(ds)) == [r[0] for r in daily["em_S1"]["rows"] if r[0] >= START]
    )
    bars = {}
    for key in KEYS:
        if key[1] == "1":
            b = {
                n: group((extra if n == 15 else recent)[key[0] + str(n)]["rows"])
                for n in (60, 30, 15, 5)
            }
            b["s"] = group(daily["sina_" + key]["rows"])
            b["q"] = group(qq[key]["rows"])
        else:
            b = {n: group(a[f"{key}_{n}"]["rows"]) for n in (60, 30, 15, 5)}
            b["s"] = group(a[key + "_240"]["rows"])
            b["q"] = group(
                [r for y in range(2022, 2027) for r in a[f"{key}_{y}"]["rows"]]
            )
        bars[key] = b
    return ds, bars


def aggregate(z):
    return (
        z[0][0],
        z[-1][1],
        max(r[2] for r in z),
        min(r[3] for r in z),
        sum(r[4] for r in z),
    )


def quality(ds, bars):
    out = {}
    agree = defaultdict(set)
    for key, b in bars.items():
        cnt = Counter()
        for d in ds:
            h = b[60].get(d, {})
            if len(h) != 5:
                continue
            cnt["full"] += 1
            whole = aggregate([h[t] for t in sorted(h)])
            for tag in ("s", "q"):
                z = b[tag].get(d, {}).get("")
                if z and (z[0], z[2:4]) == (whole[0], whole[2:4]):
                    cnt[tag] += 1
                else:
                    agree[d].add(key)
            for n in (30, 15, 5):
                short = b[n].get(d, {})
                if len(short) != 270 // n:
                    continue
                cnt[f"n{n}"] += 1
                flat = [short[t] for t in sorted(short)]
                restored = [
                    aggregate(flat[i : i + 60 // n])
                    for i in range(0, len(flat), 60 // n)
                ]
                if restored == [h[t] for t in sorted(h)]:
                    cnt[f"volume{n}"] += 1
                if [v[:4] for v in restored] == [h[t][:4] for t in sorted(h)]:
                    cnt[f"prices{n}"] += 1
        out[key] = dict(cnt)
    return out, agree


def inputs(ds, bars):
    out = {}
    for i, d in enumerate(ds):
        if d > END:
            break
        group = {}
        for key, b in bars.items():
            h = b[60].get(d, {})
            if not all(t in h for t in ("11:30", "14:00", "16:00")):
                continue
            u, w, span = times(ds, i, int(key[1]))
            entry = {
                "u": u,
                "w": w,
                "span": span,
                "signal": h["11:30"][1],
                "early": h["14:00"][0],
                "late": h["16:00"][0],
            }
            for n in (5, 15, 30):
                z = b[n].get(d, {})
                if len(z) != 270 // n:
                    continue
                entry["e" + str(n)] = z[f"13:{2 * n:02d}" if n < 30 else "14:00"][0]
                entry["l" + str(n)] = (
                    z[f"15:{2 * n:02d}"][0] if n < 30 else entry["late"]
                )
                if n == 15:
                    entry.update(
                        low=z["13:15"][3], high=z["13:15"][2], endhigh=z["15:15"][2]
                    )
            group[key] = entry
        out[d] = group
    return out


def choose(b, rule, fee=100):
    if rule.isdigit():
        return int(rule)
    return max(
        sorted(b),
        key=lambda n: (
            b[n]["signal"] if rule == "G" else amt(b[n]["signal"], b[n]["span"], n, fee)
        ),
    )


def record(row, label):
    m, r = label
    switch = r in "GN"
    ref = 1 if switch else int(r)
    anchor = row[m + str(ref)]
    b = {
        i: row[m + str(i)]
        for i in range(1, 5)
        if m + str(i) in row and row[m + str(i)]["u"] == anchor["u"]
    }
    n = choose(b, r)
    a = b[n]
    span = a["span"]
    assert (a["u"], a["w"], span) == (anchor["u"], anchor["w"], anchor["span"])
    baseline = "early" if switch else "late"
    x = a["early"]
    y = anchor[baseline]
    different = not switch or n != 1
    p = amt(x, span, n)
    q = amt(y, span, ref)

    def diff(x, y):
        return amt(x, span, n) - amt(y, span, ref)

    t = choose(b, r, 50)
    ans = {
        "u": a["u"],
        "w": a["w"],
        "days": span,
        "nom": n,
        "allowed": sorted(b),
        "p": p,
        "q": q,
        "delta": p - q,
        "gross": amt(x, span, n, 0) - amt(y, span, ref, 0),
        "slip": diff(max(x - 50, 0), y) if different else 0,
        "half": amt(b[t]["early"], span, t, 50) - amt(y, span, ref, 50),
    }
    if switch:
        ans["signal_gain"] = diff(a["signal"], anchor["signal"])
        ans["oracle"] = max(amt(v["early"], span, i) for i, v in b.items()) - q
    for delay in [5, 15, 30]:
        ec = "e" + str(delay)
        lc = ec if switch else "l" + str(delay)
        if ec in a and lc in anchor:
            ans[ec] = diff(a[ec], anchor[lc])
            if delay == 15:
                ans["extreme"] = (
                    diff(a["low"], anchor["high" if switch else "endhigh"])
                    if different
                    else 0
                )
    return ans


def bp(total, span):
    return total * 365 / 1000 / span if span else None


def perf(rows, k="delta"):
    rr = [z for z in rows if k in z]
    n = len(rr)
    s = sum(z[k] for z in rr)
    span = sum(z["days"] for z in rr)
    return {
        "n": n,
        "days": span,
        "fen": s,
        "bp": bp(s, span),
        "wins": sum(z[k] > 0 for z in rr),
        "losses": sum(z[k] < 0 for z in rr),
    }


def roll(trades, start):
    active = []
    ready = start
    for d, t in trades.items():
        if d >= ready:
            active.append(d)
            ready = t["u"]
    kept = [trades[d] for d in active]
    return dict(
        **perf(kept),
        strategy=sum(z["p"] for z in kept),
        reference=sum(z["q"] for z in kept),
        dates=active,
    )


def summarize(label, trades, raw, bad):
    switch = label[1] in "GN"
    focus = {d: v for d, v in trades.items() if not switch or len(v["allowed"]) > 1}
    rr = list(focus.values())
    direct = [v for v in raw.values() if not switch or len(v["allowed"]) > 1]
    first = next(iter(trades.values()))["u"]
    schedules = [roll(trades, start) for start in trades if start < first]
    details = {
        k: perf(rr, k)
        for k in ["gross", "slip", "half", "e5", "e15", "e30", "extreme"]
        + (["oracle", "signal_gain"] if switch else [])
    }
    detail = dict(
        **perf(rr),
        own=perf(direct),
        clean=perf([v for d, v in focus.items() if not bad[d]]),
        count=dict(Counter(v["nom"] for v in rr)),
        trim=perf(sorted(rr, key=lambda z: z["delta"])[:-10]),
        changed=sum(v["nom"] != 1 for v in rr),
        nonoverlap=schedules,
        pre=perf([v for d, v in focus.items() if d < "2025"]),
        post=perf([v for d, v in focus.items() if d >= "2025"]),
        years={
            y: perf([v for d, v in focus.items() if d[:4] == str(y)])
            for y in range(2022, 2027)
        },
        controls=details,
        by_span={
            s: perf([v for v in rr if v["days"] == s])
            for s in sorted({v["days"] for v in rr})
        },
    )
    return detail


def infer(delta, spans):
    # Each 995-day sequence includes zeros on non-opportunity days
    n = len(delta)
    mu = delta.mean(0)
    v = delta - mu
    long = (v * v).sum(0)
    for j in range(1, 21):
        long += 2 * (1 - j / 21) * (v[j:] * v[:-j]).sum(0)
    t = np.divide(
        delta.sum(0), np.sqrt(long), where=long > 0, out=np.zeros(len(LABELS))
    )
    rng = np.random.default_rng(281)
    b, res = divmod(n, 21)
    starts = rng.integers(n, size=(19999, b + 1))

    def blocks(z):
        cum = np.vstack(
            (np.zeros(z.shape[1]), np.cumsum(np.vstack([z, z[:21]]), axis=0))
        )
        acc = (cum[21:] - cum[:-21])[starts[:, :b]].sum(1)
        return acc + cum[starts[:, -1] + res] - cum[starts[:, -1]]

    sims = blocks(delta)
    p = (1 + (sims >= 2 * delta.sum(0)).sum(0)) / 20000
    order = p.argsort()
    holm = np.minimum(1, np.maximum.accumulate(p[order] * np.arange(len(p), 0, -1)))[
        order.argsort()
    ]
    ci = np.percentile(sims * 0.365 / blocks(spans), [2.5, 97.5], axis=0)
    return [
        {
            "t": float(t[i]),
            "p": float(p[i]),
            "holm": float(holm[i]),
            "ci": ci[:, i].tolist(),
        }
        for i in range(len(p))
    ]


def eligible(label, s):
    sc = s["controls"]
    count = s["n"] >= 170 and s["changed"] >= 40 if label[1] in "GN" else s["n"] >= 750
    return (
        count
        and s["bp"] >= 5
        and s["t"] >= 3
        and s["holm"] <= 0.05
        and sc["e15"]["n"] >= 40
        and all(
            x["fen"] > 0
            for x in [
                s["pre"],
                s["post"],
                s["trim"],
                s["own"],
                s["clean"],
                s["nonoverlap"][0],
                sc["slip"],
                sc["e15"],
            ]
        )
    )


def run():
    ds, bars = days_and_bars()
    qa, bad = quality([d for d in ds if d <= END], bars)
    panel = inputs(ds, bars)
    common = {d: z for d, z in panel.items() if len(z) == 8}
    allrows = {}
    summary = {}
    for label in LABELS:
        m, r = label
        needed = [m + str(n) for n in range(1, 5)] if r in "GN" else [label]
        own = {
            d: record(z, label) for d, z in panel.items() if all(k in z for k in needed)
        }
        trades = {d: own[d] for d in common}
        allrows[label] = trades
        summary[label] = summarize(label, trades, own, bad)
        if r.isdigit():
            matches = []
            total = []
            for d, z in common.items():
                t = trades[d]
                one = z[m + "1"]
                diff = amt(one["early"], one["span"], 1) - amt(
                    one["late"], one["span"], 1
                )
                change = t["delta"] - diff
                total.append({"days": one["span"], "delta": diff})
                if one["u"] == t["u"]:
                    matches.append({"days": t["days"], "delta": change})
            summary[label].update(
                short_clock=perf(total), matched_clock_gap=perf(matches)
            )

    def array(k):
        return np.array(
            [
                [
                    allrows[x][d][k]
                    if x[1].isdigit() or len(allrows[x][d]["allowed"]) > 1
                    else 0
                    for x in LABELS
                ]
                for d in common
            ]
        )

    for label, stats in zip(LABELS, infer(array("delta"), array("days")), strict=True):
        s = summary[label]
        s.update(stats)
        s["observe"] = eligible(label, s)
        print(
            label,
            s["n"],
            s["changed"],
            s["fen"],
            *[
                round(w, 5)
                for w in [
                    s["bp"],
                    s["t"],
                    s["holm"],
                    s["controls"]["e15"]["bp"],
                    s["nonoverlap"][0]["bp"],
                ]
            ],
            s["observe"],
        )
    obj = {
        "quality": qa,
        "excluded": {d: sorted(z) for d, z in bad.items() if z},
        "days": len(common),
        "tests": summary,
    }
    (HERE / "results.json").write_text(
        json.dumps(obj, indent=2, allow_nan=False) + "\n"
    )
    save("trades.json.gz", {"panel": panel, "orders": allrows})


if __name__ == "__main__":
    run()
