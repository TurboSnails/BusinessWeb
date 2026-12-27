"""Additional source checks and concentration measures. No additional trading rules."""

import gzip
import json
from collections import Counter
from itertools import accumulate
from statistics import mean

from sale314 import ROOT, by_day, gain, load, mills, summarize


def independent_close(rows):
    snap = load("snapshot")
    extra = load("extra")["prices"]
    out = {}
    for row in rows:
        k, d = row["code"], row["day"]
        if d > "2026-11-27":
            close = next(mills(p) for t, p, *_ in extra[k]["em"] if t == d and p)
        else:
            x = snap["cb_daily_cols"][k]
            ds = [snap["dates"][i] for i in accumulate(x["d"])]
            close = sum(z or 0 for z in x["c"][: ds.index(d) + 1])
        if close != mills(row["px"]["C"]):
            out[k] = [close / 1000, row["px"]["C"]]
    return out


def check(rows):
    sources = load("checks")["checks"]
    days = by_day(rows, "NO")

    def group(rs):
        tot = sum(r["weight"] for r in rs)
        delta = sum(r["weight"] * r["diff"]["NO"] for r in rs)
        return {
            "count": len(rs),
            "days": len({r["day"] for r in rs}),
            "gain": delta,
            "expected": tot,
            "weighted": delta / tot,
            "ticket": mean(r["diff"]["NO"] for r in rs),
            "up": sum(r["diff"]["NO"] > 0 for r in rs),
            "cap": sum(r["px"]["O"] == 130 for r in rs),
            "main": summarize(rs, "NO"),
        }

    out = {
        "closes": independent_close(rows),
        "all": group(rows),
        "cap": group([r for r in rows if r["px"]["O"] == 130]),
        "below": group([r for r in rows if r["px"]["O"] != 130]),
        "years": {},
        "hours": {},
        "dates": len(days),
    }
    for y in ["2022", "2023", "2024", "2025", "2026"]:
        out["years"][y] = {
            **group([r for r in rows if r["day"][:4] == y]),
            "leave": summarize([r for r in rows if r["day"][:4] != y], "NO"),
        }
    for market in ["SH", "SZ"]:
        counts = Counter()
        for r in rows:
            if r["market"] != market:
                continue
            bars = sources[r["code"]].get("60", [None, []])[1]
            for key, date, label in [
                ("O", r["day"], "10:30"),
                ("N", r["end"], "10:30"),
                ("C", r["day"], "15:00"),
            ]:
                a = next(
                    (v for v in bars if v[0] == date + " " + label and float(v[5]) > 0),
                    None,
                )
                if a:
                    counts[key] += 1
                    counts[key + "OK"] += int(
                        abs(mills(a[4 if key == "C" else 1]) - mills(r["px"][key])) <= 1
                    )
                    if key == "N":
                        r["checks"]["nextOnly"] = {
                            "delta": gain(float(a[3]), r["px"]["O"], r["days"])
                        }
        out["hours"][market] = dict(counts)
    matched = [r for r in rows if "nextOnly" in r["checks"]]
    out["nextLow"] = {
        "count": len(matched),
        "delta": summarize(matched, "NO", "nextOnly"),
    }
    if (ROOT / "notices.json.gz").exists():
        hits = json.loads(gzip.decompress((ROOT / "notices.json.gz").read_bytes()))
        exact = [r for r in rows if hits.get(r["code"], {}).get("match")]
        out["verified"] = group(exact)
        out["unmatched"] = [r["code"] for r in rows if r not in exact]
    return out


if __name__ == "__main__":
    result = check(json.loads(gzip.decompress((ROOT / "orders.json.gz").read_bytes())))
    (ROOT / "audit.json").write_text(
        json.dumps(result, indent=2, allow_nan=False) + "\n"
    )
