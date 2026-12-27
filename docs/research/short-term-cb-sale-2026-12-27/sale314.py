"""L-314. Sell the same pre-existing ten bonds once, compare net proceeds (CNY)."""

import gzip
import hashlib
import json
from collections import defaultdict
from datetime import date
from math import sqrt
from pathlib import Path
from statistics import mean, median

import numpy as np

ROOT = Path(__file__).resolve().parent
LAB = ROOT.parent
OLD = LAB / "short-term-newcb-2026-12-25"
FILES = {
    "alt": ROOT / "raw.json.gz",
    "first": OLD / "quotes.json.gz",
    "later": OLD / "later_quotes.json.gz",
    "cal1": OLD / "calendar.json",
    "cal2": OLD / "later_calendar.json",
    "snapshot": LAB / "cbond-double-low-2026-11-30/inputs.json.gz",
    "extra": LAB / "short-term-newcb-extension-2026-12-26/inputs.json.gz",
    "checks": ROOT / "checks.json.gz",
}
RULES = {"NO": ("N", "O"), "CO": ("C", "O"), "NC": ("N", "C"), "cap": ("N", "C")}


def load(k):
    p = FILES[k]
    return json.loads(
        gzip.decompress(p.read_bytes()) if p.suffix == ".gz" else p.read_bytes()
    )


def mills(value):
    return round(float(value) * 1000)


def bounds(p):
    return ((p * 8 + 5) // 10, (p * 12 + 5) // 10)


def prep(issues):
    old = load("snapshot")
    listed = {
        r["SECURITY_CODE"]: r["LISTING_DATE"][:10]
        for r in old["cb_list"]
        if r["LISTING_DATE"]
        and r["LISTING_DATE"][:10] >= "2022-08-01"
        and not r["SECURITY_CODE"].startswith("404")
    }
    extra = load("extra")
    for k, v in extra["issues"].items():
        assert k not in listed or v["listed"] == listed[k]
        listed[k] = v["listed"]
    assert listed == {k: e["day"] for k, e in issues.items()}
    ds = sorted(
        set(
            load("cal1")
            + load("cal2")
            + [
                d
                for d, o, c, v in extra["prices"]["511380"]["days"]
                if min(o, c, v) > 0
            ]
        )
    )
    assert ds[-1] == "2026-12-25"
    books = {k: {} for k in issues}
    overlap = 0
    for src in (
        load("first"),
        load("later"),
        {k: v["days"] for k, v in extra["prices"].items()},
    ):
        for k, r in books.items():
            for d, o, c, v in src.get(k, []):
                if d < listed[k] or d > str(
                    date.fromordinal(date.fromisoformat(listed[k]).toordinal() + 21)
                ):
                    continue
                if min(o, c, v) <= 0:
                    continue
                z = mills(o), mills(c), v
                if d in r:
                    assert r[d][:2] == z[:2], (d, k, r[d], z)
                    overlap += 1
                else:
                    r[d] = z
    return ds, books, overlap


def next_sell(ds, book, i):
    ref = book[ds[i]][1]
    for j in range(i + 1, i + 7):
        if j >= len(ds):
            raise ValueError("unfinished")
        d = ds[j]
        if d not in book:
            continue
        o, c, _ = book[d]
        floor, cap = bounds(ref)
        assert floor <= o <= cap, (o, floor, cap)
        if o > floor:
            return d, o, j - i - 1
        ref = c
    return ds[i + 6], 0, 6


def gain(later, early, days, stress=0):
    return later * 10 * (0.9985 - stress) - early * 10 * 0.9985 * (
        1 + 0.02 * days / 365
    )


def record(k, e, ds, book):
    d = e["day"]
    i = ds.index(d)
    o, c, _ = book[d]
    assert 70000 <= o <= 130000 and 56700 <= c <= 157300, (k, o, c)
    assert e["unit"] == 1000 and e["price"] == 100 and e["rate"] > 0
    end, n, delay = next_sell(ds, book, i)
    days = (date.fromisoformat(end) - date.fromisoformat(d)).days
    px = {"O": o / 1000, "C": c / 1000, "N": n / 1000}
    diff = {}
    stress = {}
    for name, (a, b) in RULES.items():
        trade = name != "cap" or o == 130000
        for cost, out in [(0, diff), (0.005, stress)]:
            out[name] = (
                gain(px[a], px[b], days if a == "N" else 0, cost) if trade else 0.0
            )
    return dict(
        code=k,
        market="SH" if k.startswith("11") else "SZ",
        **e,
        end=end,
        days=days,
        delay=delay,
        px=px,
        weight=e["rate"] * 10,
        diff=diff,
        stress=stress,
    )


def audit(r, feed):
    q = {x[0]: x[1:] for x in feed.get("qq", [None, []])[1]}
    dates = [r["day"], r["end"]]
    px = r["px"]
    out = {}
    if all(d in q for d in dates):
        qq = [float(q[dates[0]][0]), float(q[dates[0]][1]), float(q[dates[1]][0])]
        out["qq"] = {
            "prices": qq,
            "match": all(
                mills(z) == mills(v) for z, v in zip(qq, px.values(), strict=True)
            ),
        }
    for scale, start in [("60", "10:30"), ("5", "09:35")]:
        if scale not in feed:
            continue
        bars = feed[scale][1]
        first, last = [
            next((v for v in bars if v[0] == d + " " + start and float(v[5]) > 0), None)
            for d in dates
        ]
        close = next(
            (v for v in bars if v[0] == dates[0] + " 15:00" and float(v[5]) > 0), None
        )
        item = {
            "closeMatch": None
            if not close
            else abs(mills(close[4]) - mills(px["C"])) <= 1
        }
        if (
            first
            and last
            and abs(mills(first[1]) - mills(px["O"])) <= 1
            and abs(mills(last[1]) - mills(px["N"])) <= 1
        ):
            assert 0 < float(last[3]) <= float(last[1])
            item["low"] = float(last[3])
            item["delta"] = gain(float(last[3]), px["O"], r["days"])
            item["minVolume"] = min(float(first[5]), float(last[5])) * (
                10 if r["market"] == "SH" else 1
            )
        out[scale] = item
    return out


def by_day(rows, key, field="diff"):
    dates = defaultdict(list)
    for r in rows:
        v = (
            r[field][key]
            if field in ["diff", "stress"]
            else r["checks"][field]["delta"]
        )
        dates[r["day"]].append([v, v * r["weight"]])
    return {
        d: (mean(v[0] for v in z), sum(v[1] for v in z), len(z))
        for d, z in dates.items()
    }


def unit(data, j):
    return sum(z[j] for z in data) / (len(data) if j == 0 else sum(z[2] for z in data))


def summarize(rows, key, field="diff"):
    d = by_day(rows, key, field)
    return [unit(list(d.values()), j) for j in range(2)]


def stats(d, j, ix):
    month = np.zeros((53, 2))
    for day, v in d.items():
        i = (int(day[:4]) - 2022) * 12 + int(day[5:7]) - 8
        assert 0 <= i < 53
        month[i] += [v[j], v[2] if j else 1]
    x, n = month.T
    avg = x.sum() / n.sum()
    s = x - avg * n
    var = s @ s + 2 * sum((1 - i / 3) * (s[i:] @ s[:-i]) for i in [1, 2])
    boot = s[ix].sum(axis=1) / n[ix].sum(axis=1)
    trim = sorted(d.values(), key=lambda z: z[j])[:-10]
    return {
        "avg": avg,
        "t": x.sum() / sqrt(var),
        "p": (1 + int((boot >= avg).sum())) / (len(boot) + 1),
        "ci": (avg - np.quantile(boot, [0.975, 0.025])).tolist(),
        "trim": unit(trim, j),
    }


def holm(ps):
    out = {}
    p = 0
    for i, k in enumerate(sorted(ps, key=ps.get)):
        p = max(p, min(1, (len(ps) - i) * ps[k]))
        out[k] = p
    return out


def analyze():
    raw = load("checks")
    for k, v in load("alt").items():
        if v:
            raw["checks"][k]["qq"] = v
    issues = raw["issues"]
    ds, books, count = prep(issues)
    rows = []
    for k, e in sorted(issues.items(), key=lambda kv: (kv[1]["day"], kv[0])):
        r = record(k, e, ds, books[k])
        r["checks"] = audit(r, raw["checks"][k])
        rows.append(r)
    rng = np.random.Generator(np.random.PCG64(314))
    ix = ((rng.integers(53, size=(49999, 18, 1)) + np.arange(3)) % 53).reshape(-1, 54)[
        :, :53
    ]
    tests = {}
    subsets = {
        "early": [r for r in rows if r["day"] < "2024"],
        "late": [r for r in rows if r["day"] >= "2024"],
    }
    for k in ("SH", "SZ", "2022", "2023", "2024", "2025", "2026"):
        subsets[k] = [r for r in rows if r["market"] == k or r["day"][:4] == k]
    for key in RULES:
        d = by_day(rows, key)
        a = [r for r in rows if key != "cap" or r["px"]["O"] == 130.0]
        val = [r["diff"][key] for r in rows]
        worst = min(rows, key=lambda r: r["diff"][key])
        tests[key] = {
            "days": len(d),
            "activeDays": len({r["day"] for r in a}),
            "active": len(a),
            "wins": sum(v > 0 for v in val),
            "mean": mean(val),
            "median": median(val),
            "worst": [worst["code"], min(val)],
            "ticket": stats(d, 0, ix),
            "application": stats(d, 1, ix),
            "stress": summarize(rows, key, "stress"),
            "groups": {k: summarize(v, key) for k, v in subsets.items()},
        }
    adjusted = holm(
        {k: max(v["ticket"]["p"], v["application"]["p"]) for k, v in tests.items()}
    )
    for k, v in tests.items():
        v["holm"] = adjusted[k]
        v["passStat"] = bool(
            v["activeDays"] >= 60
            and all(r["px"]["N"] > 0 for r in rows)
            and v["ticket"]["avg"] >= 5
            and v["application"]["avg"] >= 0.1
            and min(v[m]["t"] for m in ["ticket", "application"]) >= 3
            and v["holm"] <= 0.05
            and min(v[m]["trim"] for m in ["ticket", "application"]) > 0
            and min(v["stress"]) > 0
            and all(min(v["groups"][j]) > 0 for j in ("SH", "SZ", "early", "late"))
        )
    checks = {}
    for scale in ("60", "5"):
        a = [r for r in rows if "low" in r["checks"].get(scale, {})]
        checks[scale] = {
            "n": len(a),
            "days": len(by_day(a, "NO")),
            "closeN": sum(
                r["checks"].get(scale, {}).get("closeMatch") is not None for r in rows
            ),
            "closeOK": sum(
                r["checks"].get(scale, {}).get("closeMatch") is True for r in rows
            ),
            "minVolume": min(r["checks"][scale]["minVolume"] for r in a),
            "same": summarize(a, "NO"),
            "stress": summarize(a, "NO", scale),
        }
    qq = [r for r in rows if r["checks"].get("qq")]
    checks["qq"] = {
        "n": len(qq),
        "different": [r["code"] for r in qq if not r["checks"]["qq"]["match"]],
    }
    tests["NO"]["watch"] = bool(
        tests["NO"]["passStat"]
        and checks["60"]["days"] >= 60
        and min(checks["60"]["stress"]) > 0
    )
    return {
        "hashes": {
            k: hashlib.sha256(p.read_bytes()).hexdigest() for k, p in FILES.items()
        },
        "n": len(rows),
        "overlap": count,
        "tests": tests,
        "checks": checks,
        "expected": sum(r["weight"] for r in rows),
        "delay": [r["code"] for r in rows if r["delay"]],
    }, rows


if __name__ == "__main__":
    res, rows = analyze()
    (ROOT / "results.json").write_text(
        json.dumps(res, indent=2, allow_nan=False) + "\n"
    )
    (ROOT / "orders.json.gz").write_bytes(
        gzip.compress(
            json.dumps(
                rows, ensure_ascii=False, allow_nan=False, separators=(",", ":")
            ).encode(),
            mtime=0,
        )
    )
