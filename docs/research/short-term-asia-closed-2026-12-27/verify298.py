"""Second source. Quotes only, limited to available US trading days ending 2026-11-27."""

import hashlib
import json
import subprocess
import sys
import time
from collections import defaultdict
from statistics import mean

from closed298 import CAL, HERE, SYMBOLS, packed, read


def capture(cache):
    data = {}
    for ticker in SYMBOLS.values():
        url = f"https://api.stockanalysis.com/api/symbol/e/{ticker}/history?range=5Y"
        file = cache / (ticker + ".5y")
        if not file.exists():
            time.sleep(0.6)
            file.write_bytes(
                subprocess.check_output(
                    [
                        "curl",
                        "-fsSL",
                        "--compressed",
                        "--max-time",
                        "30",
                        "--retry",
                        "2",
                        "-A",
                        "Mozilla/5.0",
                        url,
                    ]
                )
            )
        raw = file.read_bytes()
        rows = {
            x["t"]: [x["o"], x["c"]]
            for x in json.loads(raw)["data"]
            if x["t"] <= "2026-11-27"
        }
        print(ticker, len(rows), min(rows), max(rows), flush=True)
        data[ticker] = {
            "url": url,
            "hash": hashlib.sha256(raw).hexdigest(),
            "rows": rows,
        }
    packed("other.json.gz", data)


def run():
    local = read(HERE / "us.json.gz")
    other = read(HERE / "other.json.gz")
    dates = read(CAL)["days"]["XNYS"]
    last = dict(zip(dates[1:], dates))
    results = {}
    for ticker, meta in other.items():
        prices = local[ticker]["bars"]
        dist = [
            abs(float(v[j]) - prices[d][j])
            for d, v in meta["rows"].items()
            for j in [0, 1]
        ]
        results[ticker] = {
            "pairs": len(dist) // 2,
            "aboveCent": sum(v > 0.01001 for v in dist),
            "max": max(dist),
        }
    overlap = []
    allmoves = defaultdict(list)
    for r in read(HERE / "matches.json.gz"):
        k = SYMBOLS[r["market"]]
        p, d, u = last[r["day"]], r["day"], r["sell"]
        w = other[k]["rows"]
        if any(day not in other[s]["rows"] for s in (k, "SPY") for day in [p, d, u]):
            continue
        gaps = []
        for ticker in (k, "SPY"):
            z = other[ticker]["rows"]
            gaps.append(
                (z[d][0] + local[ticker]["actions"]["dividends"].get(d, 0)) / z[p][1]
            )
        ret = (
            (w[u][0] + local[k]["actions"]["dividends"].get(u, 0)) / w[d][1] - 1
        ) * 10000
        overlap.append(
            [
                k,
                d,
                u,
                ret,
                r["night"],
                abs(ret - r["night"]),
                ("weak" if gaps[0] < gaps[1] else "strong") != r["side"],
            ]
        )
        allmoves[r["side"], d].append(ret)
    out = {
        "quotes": results,
        "covered": len(overlap),
        "changed": sum(r[-1] for r in overlap),
        "maxDiff": max(overlap, key=lambda r: r[-2]),
        "extremes": sorted(overlap, key=lambda r: r[4])[:5],
        "sample": {
            side: mean(mean(v) for (s, _), v in allmoves.items() if s == side)
            for side in ["weak", "strong"]
        },
    }
    (HERE / "other.json").write_text(json.dumps(out, indent=2) + "\n")


if __name__ == "__main__":
    if len(sys.argv) > 1:
        from pathlib import Path

        capture(Path(sys.argv[1]))
    run()
