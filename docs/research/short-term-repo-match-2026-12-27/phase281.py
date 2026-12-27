"""Explain existing four-day late accounts versus rolling one-day contracts."""

import json

from match281 import HERE, amt, bp, load


def run():
    data = load(HERE / "trades.json.gz")
    tests = json.loads((HERE / "results.json").read_text())["tests"]
    result = {}
    for m in "HS":
        series = []
        for path in tests[m + "4"]["nonoverlap"]:
            segments = []
            for d in path["dates"]:
                t = data["orders"][m + "4"][d]
                days = [
                    q[m + "1"] for day, q in data["panel"].items() if d <= day < t["u"]
                ]
                assert sum(z["span"] for z in days) == t["days"]
                diff = t["q"] - sum(amt(z["late"], z["span"], 1) for z in days)
                segments.append(
                    {
                        "d": d,
                        "days": t["days"],
                        "delta": diff,
                        "fee_extra": 400 - 100 * len(days),
                    }
                )

            def summary(rows):
                n = sum(z["delta"] for z in rows)
                days = sum(z["days"] for z in rows)
                return {
                    "n": len(rows),
                    "fen": n,
                    "bp": bp(n, days),
                    "win": sum(z["delta"] > 0 for z in rows),
                }

            series.append(
                {
                    "full": summary(segments),
                    "trim": summary(sorted(segments, key=lambda z: z["delta"])[:-10]),
                    "recent": summary([z for z in segments if z["d"] >= "2026"]),
                    "best": sorted(segments, key=lambda z: -z["delta"])[:10],
                    "segments": segments,
                }
            )
            print(
                m,
                segments[0]["d"],
                series[-1]["full"],
                series[-1]["trim"],
                series[-1]["recent"],
                series[-1]["best"][0],
            )
        result[m] = series
    (HERE / "phase.json").write_text(json.dumps(result, separators=(",", ":")) + "\n")


if __name__ == "__main__":
    run()
