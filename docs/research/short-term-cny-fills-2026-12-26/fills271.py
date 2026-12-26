"""Reconcile 15-minute fragments with CFFEX exchange daily quotes and L-267."""

import csv
import gzip
import json
from collections import Counter
from decimal import Decimal
from pathlib import Path
from statistics import mean

ROOT = Path(__file__).resolve().parent
OLD = ROOT.parent / "short-term-cny-spread-2026-12-26/results.json"
DAILY = ROOT.parent / "short-term-futures-basis-2026-12-26/contracts.csv.gz"
MODES = [
    "daily",
    "feed",
    "end15",
    "second",
    "end30",
    "lateIC",
    "lateIF",
    "oneBad",
    "worst",
    "best",
    "wideLow",
    "wideHigh",
]
MULT = [200, 300, 200, 300]
BUY = [True, False, False, True]


def px(x):
    v = Decimal(x) * 10
    assert int(v) == v
    return int(v)


def merge(rows):
    return [
        rows[0][0],
        max(r[1] for r in rows),
        min(r[2] for r in rows),
        rows[-1][3],
        sum(r[4] for r in rows),
    ]


def decode(rows, scale, official_close):
    raw = {r[0][11:16]: [*map(px, r[1:5]), int(r[5])] for r in rows}
    assert len(raw) == len(rows) and sorted(raw) == list(raw)
    if not raw:
        return {"status": "absent"}
    if ("09:15" in raw and raw["09:15"][4]) or (
        "09:30" in raw and raw["09:30"][1] != raw["09:30"][2]
    ):
        return {"status": "ambiguous"}
    times = [
        f"{i // 60:02d}:{i % 60:02d}"
        for start in (570, 780)
        for i in range(start + scale, start + 121, scale)
    ]
    head = raw.pop("09:30", None)
    raw.pop("09:15", None)
    tail = raw.pop("15:15" if scale == 15 else "15:30", None)
    if tail and (len(set(tail[:4])) != 1 or official_close != tail[3]):
        return {"status": "ambiguous"}
    if not set(raw) <= set(times):
        return {"status": "ambiguous"}
    if any(t not in raw or not raw[t][4] for t in times[: 30 // scale]):
        return {"status": "incomplete"}
    if head and head[4]:
        raw[times[0]] = merge([head, raw[times[0]]])
    if tail:
        raw["15:00"] = merge([raw["15:00"], tail])
    for o, h, l, c, v in raw.values():
        if v and not 0 < l <= min(o, c) <= max(o, c) <= h:
            return {"status": "geometry"}
    valid = [r for r in raw.values() if r[4]]
    return {
        "status": "ok",
        "first": valid[0],
        "second": valid[1] if scale == 15 else None,
        "half": merge(valid[: 30 // scale]),
        "full": merge(valid),
        "grid": list(raw) == times,
        "extraOpen": head[4] if head else None,
        "extraEnd": tail[4] if tail else None,
    }


def reconcile(d, raw, extra):
    out = {"daily": d, **decode(raw, 15, d[3])}
    if out["status"] != "ok":
        out["bounds"] = [d[2], d[1]]
        return out
    r = out["full"]
    bar = out["first"]
    out.update(
        delta=[x - y for x, y in zip(r, d, strict=True)],
        inside=bar[2] <= d[0] <= bar[1],
        hlcv=out["grid"] and r[1:] == d[1:],
        strict=out["grid"] and r == d,
        share=bar[4] / d[4],
        bounds=[
            min(bar[2], d[0], d[2] if r[2] != d[2] else d[0]),
            max(bar[1], d[0], d[1] if r[1] != d[1] else d[0]),
        ],
    )
    if extra is not None:
        half = decode(extra, 30, d[3])
        out["match30"] = half["status"] == "ok" and out["half"] == half["first"]
        out["status30"] = half["status"]
    return out


def cost(p, k):
    # p is in 0.1 points. Return integer cents.
    return (p * k + 500) // 1000 + 40 * k


def calc(prices):
    gross = sum(
        (-1 if buy else 1) * p * k * 10
        for p, buy, k in zip(prices, BUY, MULT, strict=True)
    )
    fees = sum(cost(p, k) for p, k in zip(prices, MULT, strict=True))
    return {
        "prices": prices,
        "gross": gross / 100,
        "net": (gross - fees) / 100,
        "double": (gross - 2 * fees) / 100,
    }


def evaluate(quotes, mode):
    daily = [q["daily"][0] for q in quotes]
    if mode == "daily":
        return calc(daily)
    if mode in ("wideLow", "wideHigh"):
        return calc(
            [
                q["bounds"][int(buy == (mode == "wideLow"))]
                for q, buy in zip(quotes, BUY, strict=True)
            ]
        )
    if mode == "oneBad":
        worst = evaluate(quotes, "worst")["prices"]
        alts = [
            calc([worst[i] if i in (a, b) else p for i, p in enumerate(daily)])
            for a in (0, 1)
            for b in (2, 3)
        ]
        return min(alts, key=lambda z: z["net"])
    prices = []
    for q, buy, k in zip(quotes, BUY, MULT, strict=True):
        one, two = q["first"], q["second"]
        prices.append(
            {
                "feed": one[0],
                "end15": one[3],
                "second": two[0],
                "end30": two[3],
                "lateIC": two[0] if k == 200 else one[0],
                "lateIF": two[0] if k == 300 else one[0],
                "worst": one[1] if buy else one[2],
                "best": one[2] if buy else one[1],
            }[mode]
        )
    return calc(prices)


def window(year, w, tape):
    ic, fu = w["legs"]
    assert ic["contract"].startswith("IC") and fu["contract"].startswith("IF")
    keys = [
        leg["contract"] + "-" + leg[t] for t in ("start", "end") for leg in (ic, fu)
    ]
    bars = [tape[k] for k in keys]
    valid = all(q["status"] == "ok" for q in bars)
    flags = {
        f: valid and all(q.get(f, False) for q in bars)
        for f in ("strict", "hlcv", "match30")
    }
    variants = {
        mode: evaluate(bars, mode)
        for mode in MODES
        if valid or mode in ("daily", "wideLow", "wideHigh")
    }
    assert abs(variants["daily"]["net"] - w["net"]) < 1e-5, (
        year,
        keys,
        w["net"],
        variants["daily"],
    )
    assert abs(variants["daily"]["gross"] - w["gross"]) < 1e-5
    result = {"keys": keys, "valid": valid, **flags, "variants": variants}
    if valid:

        def diff(m):
            p = variants[m]["prices"]
            return [
                round((x - q["daily"][0]) * k * (1 if buy else -1) / 10, 2)
                for x, q, k, buy in zip(p, bars, MULT, BUY, strict=True)
            ]

        result["adverseVsOpen"] = {m: diff(m) for m in ("feed", "second", "worst")}
    return result


def summary(rows, flag, common):
    subset = [
        r
        for r in rows
        if (
            all(w[flag] for w in r["windows"].values())
            if common
            else r["windows"]["cny"][flag]
        )
    ]
    ans = {"years": [r["year"] for r in subset], "runs": {}}
    if not subset:
        return ans
    for mode in MODES:
        a = [r["windows"]["cny"]["variants"][mode] for r in subset]
        v = [e["net"] for e in a]
        rec = {
            "mean": mean(v),
            "wins": sum(x > 0 for x in v),
            "worst": min(v),
            "trim": mean(sorted(v)[:-2]) if len(v) > 2 else None,
            "double": mean(e["double"] for e in a),
        }
        if common:
            for ctrl, names in [
                ("adjacent", ("before", "after")),
                ("tenor", ("june", "sept")),
            ]:
                rec[ctrl] = mean(
                    x - mean(r["windows"][w]["variants"][mode]["gross"] for w in names)
                    for x, r in zip(v, subset, strict=True)
                )
        ans["runs"][mode] = rec
    return ans


def main():
    raw = json.loads(gzip.decompress((ROOT / "bars.json.gz").read_bytes()))
    with gzip.open(DAILY, "rt") as src:
        daily = {
            (r["code"], r["day"]): [
                *[px(r[k]) for k in ("open", "high", "low", "close")],
                int(r["volume"]),
            ]
            for r in csv.DictReader(src)
        }
    tape = {}
    for code, records in raw.items():
        if code.endswith("-15"):
            k = code[:-3]
            for day, bars in records.items():
                tape[k + "-" + day] = reconcile(
                    daily[k, day], bars, raw.get(k + "-30", {}).get(day)
                )
    rows = []
    for year in json.loads(OLD.read_text())["runs"]["open"]["rows"]:
        w = {k: window(year["year"], v, tape) for k, v in year["windows"].items()}
        rows.append({"year": year["year"], "windows": w})
    assert len(tape) == 220 and len(rows) == 11
    out = {"rows": rows, "contracts": tape}
    for name, common in [("cny", False), ("common", True)]:
        out[name] = {
            f: summary(rows, f, common)
            for f in ("valid", "strict", "hlcv", "match30")
            if not (common and f == "match30")
        }
    out["all"] = {
        m: mean(r["windows"]["cny"]["variants"][m]["net"] for r in rows)
        for m in ("daily", "wideLow", "wideHigh")
    }
    (ROOT / "results.json").write_text(
        json.dumps(out, indent=1, allow_nan=False) + "\n"
    )
    print(Counter(v["status"] for v in tape.values()), out["all"])
    for k in ("cny", "common"):
        print(k, {s: q["years"] for s, q in out[k].items()})
        for mode, v in out[k]["valid"]["runs"].items():
            print(mode, *[round(x) if x is not None else None for x in v.values()])


if __name__ == "__main__":
    main()
