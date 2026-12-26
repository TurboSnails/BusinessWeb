"""L-272. Spot and benchmark in fen, ETF prices in mills, returns in bp."""

import csv
import gzip
import json
import math
from datetime import date
from functools import lru_cache
from statistics import median

import numpy as np
from source272 import CODES, END, FIRST, ROOT, cents

OLD = ROOT.parent / "short-term-twins-2026-12-25"
CAP = 1_000_000
B = 19999


def read(path):
    return json.loads(gzip.decompress(path.read_bytes()))


def side(spot, fix):
    if not spot or not fix:
        return None
    delta = (spot - fix) * 1000
    return "U" if delta >= fix else "D" if delta <= -fix else "N"


def bp(a, b, cost=0, tick=0):
    return 10000 * ((b - tick) * (10000 - cost) / ((a + tick) * (10000 + cost)) - 1)


def status(ref, entry, close, vol):
    if not entry or vol <= 0 or entry * 1000 >= 1095 * ref:
        return "miss"
    if not close or close * 1000 <= 905 * ref:
        return "blocked"
    return "ok"


def inputs():
    etf = read(OLD / "prices.json.gz")
    mirror = read(OLD / "mirror.json.gz")
    old = {
        d: cents(p)
        for d, p in read(ROOT.parent / "etf-rotation-cn-2026-11-30/inputs.json.gz")[
            "em_au9999"
        ]
    }
    days = [r[0] for r in etf["510300"]["rows"] if FIRST <= r[0] <= END]
    assert days == sorted(set(days))
    with (ROOT / "sge.csv").open() as f:
        sge = {
            d: (int(a), int(b) if b else None) for d, a, b in list(csv.reader(f))[1:]
        }
    hourly = read(ROOT / "sina.json.gz")
    valid = set.intersection(
        *[
            {
                d
                for d, v in z.items()
                if sorted(v) == ["10:30:00", "11:30:00", "14:00:00", "15:00:00"]
            }
            for z in hourly.values()
        ]
    )
    audit = {
        "sessions": len(days),
        "extra": sorted(set(sge) - set(days)),
        "lost": [d for d in days if not sge.get(d, [None, None])[1]],
        "oldDiff": [
            d for d in days if sge.get(d, [None, None])[1] and old.get(d) != sge[d][1]
        ],
        "fullHours": len(valid),
        "firstHour": min(valid),
    }
    panel = {}
    for code in CODES:
        source = etf[code]
        assert not source["actions"]["dividends"]
        skip = set()
        for action in source["actions"]["splits"]:
            if action["date"] in days:
                i = days.index(action["date"])
                skip.update(days[i : i + 2])
        q = {
            d: [*[cents(p, 1000) for p in prices[:4]], int(prices[4]), float(prices[5])]
            for d, *prices in source["rows"]
            if d >= FIRST
        }
        assert set(q) == set(days)
        mismatches = []
        bad_hour = []
        ratios = []
        rows = []
        for i, d in enumerate(days[:-1]):
            t = days[i + 1]
            fix, spot = sge.get(d, (None, None))
            ref = q[d][1]
            o, c, h, l, vol, value = q[t]
            assert (
                l <= min(o, c) <= max(o, c) <= h
                and (l - 1) * vol <= 10 * value <= (h + 1) * vol
            )
            alt = mirror[code]["rows"].get(t)
            if not alt or [cents(p, 1000) for p in alt] != [o, c]:
                mismatches.append(t)
            if d in skip:
                ratios = []
            proxy = None
            if spot and d not in skip:
                ratio = spot / ref
                if len(ratios) >= 20:
                    proxy = 10000 * (ratio / median(ratios[-20:]) - 1)
                ratios.append(ratio)
            signal = side(spot, fix) if t not in skip else None
            check = status(ref, o, c, vol)
            row = {
                "day": d,
                "trade": t,
                "label": signal,
                "proxy": proxy,
                "ref": ref,
                "open": o,
                "close": c,
                "high": h,
                "low": l,
                "lots": vol,
                "fix": fix,
                "spot": spot,
                "x": bp(fix, spot) if fix and spot else None,
                "span": (date.fromisoformat(t) - date.fromisoformat(d)).days,
                "status": check,
                "gap": bp(ref, o),
                "total": bp(ref, c),
                "observed": bp(o, c),
            }
            for k, cost, tick in [
                ("gross", 0, 0),
                ("net", 3, 0),
                ("double", 6, 0),
                ("tick", 3, 1),
            ]:
                row[k] = (
                    bp(o, c, cost, tick)
                    if check == "ok"
                    else 0
                    if check == "miss"
                    else -10000
                )
            if t in valid:
                bars = hourly[code][t]
                a = bars["11:30:00"]
                if not (
                    l <= a[0] <= h
                    and bars["15:00:00"][3] == c
                    and bars["10:30:00"][0] == o
                ):
                    bad_hour.append(t)
                check2 = status(ref, a[0], c, a[4])
                row.update(latePrice=a[0], lateStatus=check2)
                for k, rate in [("late", 3), ("lateGross", 0)]:
                    row[k] = (
                        bp(a[0], c, rate)
                        if check2 == "ok"
                        else 0
                        if check2 == "miss"
                        else -10000
                    )
            rows.append(row)
        panel[code] = rows
        audit[code] = {
            "excludeDates": sorted(skip),
            "mirrorDiff": mismatches,
            "hourDiff": bad_hour,
        }
    return panel, audit


@lru_cache(maxsize=1)
def counts(n):
    starts = np.random.default_rng(272).integers(
        n, size=(B, math.ceil(n / 11)), dtype=np.int32
    )
    # Circular moving blocks as a base count of starts, rolled into daily weights.
    weights = np.zeros((B, n), dtype=np.int8)
    a = np.arange(B)[:, None]
    base = np.zeros_like(weights)
    np.add.at(base, (a, starts), 1)
    for j in range(11):
        weights += np.roll(base, j, axis=1)
        if j >= ((n - 1) % 11) + 1:
            weights[np.arange(B), (starts[:, -1] + j) % n] -= 1
    assert np.all(weights.sum(1) == n) and weights.min() >= 0
    return weights


def lrv(u):
    return u @ u + 2 * sum((1 - j / 11) * (u[j:] @ u[:-j]) for j in range(1, 11))


def test(value, u):
    assert abs(u.sum()) < 1e-7
    dist = counts(len(u)) @ u
    return {
        "t": value / math.sqrt(lrv(u)),
        "ci": (value + np.quantile(dist, [0.025, 0.975])).tolist(),
        "p": (1 + int(np.count_nonzero(dist >= value - 1e-8))) / (B + 1),
    }


def regression(rows, key):
    use = [r for r in rows if r["label"]]
    x = np.array([r["x"] for r in use])
    y = np.array([r[key] for r in use])
    centered = x - x.mean()
    slope = centered @ y / (centered @ centered)
    contrib = centered * (y - y.mean() - slope * centered) / (centered @ centered)
    u = np.zeros(len(rows))
    u[[bool(r["label"]) for r in rows]] = contrib
    err = 1.96 * math.sqrt(lrv(u))
    return {"slope": slope, "ci": [slope - err, slope + err]}


def book(rows, label):
    cash = peak = CAP
    dd = portion = trades = 0
    worst = 0
    for r in rows:
        if r["label"] != label:
            continue
        lots = math.floor(cash * 10**6 / (r["ref"] * 11 * 10003))
        debit = lots * r["open"] * 10003 / 100000
        if r["status"] == "miss" or debit > cash or lots == 0:
            r.update(units=0, balance=cash)
            continue
        trades += 1
        worst = min(worst, (lots * r["low"] / 10 - debit) / cash)
        credit = lots * r["close"] * 9997 / 100000 if r["status"] == "ok" else 0
        portion = max(portion, lots / r["lots"])
        cash += credit - debit
        peak = max(peak, cash)
        dd = min(dd, cash / peak - 1)
        r.update(units=lots * 100, balance=cash)
    years = (date.fromisoformat(END) - date.fromisoformat(FIRST)).days / 365.2425
    return {
        "trades": trades,
        "ending": cash,
        "annual": (cash / CAP) ** (1 / years) - 1,
        "dd": dd,
        "maxPart": portion,
        "low": worst,
    }


def mean(rows, key):
    return sum(r[key] for r in rows) / len(rows)


def compare(a, b, key="net", base="gross"):
    return {
        "n": len(a),
        "controlN": len(b),
        "net": mean(a, key),
        "diff": mean(a, key) - mean(b, base),
    }


def stats(rows, label):
    a = [r for r in rows if r["label"] == label]
    b = [r for r in rows if r["label"] == "N"]
    avg = compare(a, b)
    u = np.array(
        [(r["net"] - avg["net"]) / len(a) if r["label"] == label else 0 for r in rows]
    )
    control = mean(b, "gross")
    v = np.array(
        [(r["gross"] - control) / len(b) if r["label"] == "N" else 0 for r in rows]
    )
    main = test(avg["net"], u)
    excess = test(avg["diff"], u - v)
    stress = {
        "trim": compare(sorted(a, key=lambda r: r["net"])[:-10], b),
        "double": compare(a, b, "double"),
        "tick": compare(a, b, "tick"),
    }
    for key, ok in [
        ("early", lambda r: r["trade"] < "2024"),
        ("recent", lambda r: r["trade"] >= "2024"),
        ("regular", lambda r: r["span"] == 1),
        ("late", lambda r: "late" in r),
    ]:
        stress[key] = compare(
            list(filter(ok, a)),
            list(filter(ok, b)),
            *(["late", "lateGross"] if key == "late" else []),
        )
    return dict(
        **avg,
        main=main,
        excess=excess,
        p=max(main["p"], excess["p"]),
        same=avg["net"] - mean(b, "net"),
        control=control,
        stress=stress,
        book=book(rows, label),
        wins=sum(r["net"] > 0 for r in a),
        blocked=sum(
            r["status"] == "blocked" or r.get("lateStatus") == "blocked" for r in a + b
        ),
        **{k: mean(a, k) for k in ("x", "gap", "gross", "total")},
    )


def describe(rows):
    use = [r for r in rows if r["label"] and r["proxy"] is not None]
    signs = [r for r in use if r["label"] != "N"]
    n = [r for r in rows if r["label"] == "N"]
    return {
        "proxyN": len(use),
        "triggers": len(signs),
        "same": sum(r["x"] * r["proxy"] > 0 for r in signs),
        "corr": np.corrcoef([r["x"] for r in use], [r["proxy"] for r in use])[0, 1],
        "neutral": {k: mean(n, k) for k in ("x", "gap", "gross", "net", "total")},
        "gap": regression(rows, "gap"),
        "intraday": regression(rows, "observed"),
        "book": book(rows, "N"),
    }


def adjust(rules):
    prior = 0
    for j, k in enumerate(sorted(rules, key=lambda x: rules[x]["p"])):
        r = rules[k]
        prior = min(1, max(prior, r["p"] * (len(rules) - j)))
        r["holm"] = prior
        r["watch"] = bool(
            min(r["n"], r["controlN"]) >= 100
            and min(r["net"], r["diff"]) >= 5
            and min(r["main"]["t"], r["excess"]["t"]) >= 3
            and prior <= 0.05
            and min(min(z["net"], z["diff"]) for z in r["stress"].values()) > 0
            and r["stress"]["late"]["n"] >= 40
            and r["book"]["ending"] > CAP
            and r["book"]["trades"] >= 0.95 * r["n"]
            and r["blocked"] == 0
        )


def main():
    panel, audit = inputs()
    rules = {c + k: stats(rows, k) for c, rows in panel.items() for k in ("U", "D")}
    adjust(rules)
    out = {
        "audit": audit,
        "diagnostics": {c: describe(rows) for c, rows in panel.items()},
        "rules": rules,
    }
    (ROOT / "results.json").write_text(
        json.dumps(out, indent=1, allow_nan=False) + "\n"
    )
    (ROOT / "panel.json.gz").write_bytes(
        gzip.compress(
            json.dumps(panel, separators=(",", ":"), allow_nan=False).encode(), mtime=0
        )
    )
    for k, r in rules.items():
        print(
            k,
            r["n"],
            [round(r[f], 3) for f in ("x", "gap", "gross", "net", "diff", "holm")],
            r["watch"],
        )


if __name__ == "__main__":
    main()
