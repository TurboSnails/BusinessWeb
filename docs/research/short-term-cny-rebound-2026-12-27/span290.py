"""Post-hoc control diagnostic. Preserve both exact and two-day support failures."""

import json
from datetime import date

import numpy as np

from rebound290 import HERE, distance, load_indices, summarize, window


def gaps(cal, t):
    return (cal[t + 6] - cal[t]).days, (cal[t + 4] - cal[t + 3]).days


def matches(a, b, tol):
    return max(abs(i - j) for i, j in zip(a, b, strict=True)) <= tol


def comparison(yr, event, same, cal, candidates, tol):
    g = gaps(cal, event["t"])
    near = [p for p in candidates if matches(g, gaps(cal, p["t"]), tol)]
    out = {
        "year": yr,
        "start": event["start"],
        "gap": g,
        "candidates": len(near),
        "base": same["gap"]["y"],
        "baseR": same["gap"]["residual"],
    }
    if near:
        peer = min(near, key=lambda p: (np.linalg.norm(distance(event, p)), p["t"]))
        diff = distance(event, peer)
        out.update(
            peer=peer,
            otherGap=gaps(cal, peer["t"]),
            distance=float(np.linalg.norm(diff)),
            comparable=bool(abs(diff).max() <= 1),
            raw=event["y"] - peer["y"],
            residual=event["residual"] - peer["residual"],
        )
    return out


def groups(rows):
    have = [r for r in rows if r["candidates"]]
    out = {}
    for k, s in [
        ("all", have),
        ("early", [r for r in have if r["year"] < 2016]),
        ("late", [r for r in have if r["year"] >= 2016]),
        ("supported", [r for r in have if r["comparable"]]),
    ]:
        out[k] = {
            v: summarize(r[v] for r in s) for v in ("raw", "residual", "base", "baseR")
        }
        out[k]["years"] = [r["year"] for r in s]
    return out


def run():
    days, x, y, _, skip = load_indices()
    cal = list(map(date.fromisoformat, days))
    data = json.loads((HERE / "windows.json").read_text())["years"]
    result = {}
    for tol in [2, 0]:
        rows = []
        for case in data:
            yr = case["year"]
            pool = [
                window(i, days, x, y)
                for i in range(60, len(cal) - 6)
                if cal[i].year == yr == cal[i + 6].year
                and not skip[i - 60 : i + 6].any()
            ]
            assert len(pool) == case["same"]["pool"]
            rows.append(comparison(yr, case["event"], case["same"], cal, pool, tol))
        result[tol] = {"rows": rows, "groups": groups(rows)}
        for k, r in result[tol]["groups"].items():
            print(
                tol,
                k,
                r["years"],
                *[
                    round(r[v].get("avg", 0), 3)
                    for v in ["raw", "residual", "base", "baseR"]
                ],
            )
    (HERE / "span.json").write_text(
        json.dumps(result, indent=2, allow_nan=False) + "\n"
    )


if __name__ == "__main__":
    run()
