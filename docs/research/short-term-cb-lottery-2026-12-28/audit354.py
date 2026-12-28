"""Independent sweep of the legal starts, raw Tencent daily open and Decimal cash check."""

from datetime import date
from decimal import Decimal as D
from math import prod

import numpy as np
import pandas as pd
from fetch354 import HERE, SALE, read, write


def sweep(n, hits, width, step):
    size = 1 + (n - width) // step
    start = np.maximum(0, (hits - width + step) // step)
    stop = np.minimum(size, hits // step + 1)
    edges = np.empty(2 * len(hits), dtype=np.int64)
    edges[::2] = start * 2
    edges[1::2] = stop * 2 + 1
    edges.sort()
    levels = np.cumsum(np.where(edges % 2, -1, 1))
    assert levels[-1] == 0 and min(levels) >= 0
    gap = np.diff(edges // 2)
    weights = np.bincount(levels[:-1], weights=gap).astype(np.int64)
    weights[0] += size - sum(weights)
    return np.trim_zeros(weights, trim="b").tolist()


def verify():
    data = read(SALE / "checks.json.gz")
    alt = read(SALE / "raw.json.gz")
    draws = read(HERE / "draws.json.gz")
    pmfs = read(HERE / "blocks.json.gz")
    z = pd.read_csv(HERE / "issues.csv", dtype={"code": str})
    r = read(HERE / "results.json")
    assert set(z.code) == {
        k for k, v in data["issues"].items() if "2022-08-01" <= v["sub"] <= "2026-11-30"
    }
    unpaired = [
        v
        for p in ["titles", "numbers"]
        for v in read(HERE / (p + ".json.gz"))
        if not v["codes"]
    ]
    assert all(
        v["stamp"][:10] < "2022-08-01" or v["stamp"][:10] > "2026-12-15"
        for v in unpaired
    )
    checked = 0
    opening = []
    value = D(0)
    for v in z.itertuples():
        a = draws[v.code]
        offsets = np.concatenate(
            [
                np.arange(
                    (a["first"] - 1) // (10 ** len(s)) - 1,
                    a["last"] // (10 ** len(s)) + 1,
                    dtype=np.int64,
                )
                * 10 ** len(s)
                + int(s)
                for s in a["suffix"]
            ]
        )
        offsets = offsets[(offsets >= a["first"]) & (offsets <= a["last"])] - a["first"]
        assert len(offsets) == v.wins
        for step, mode in [(1, "starts"), (1000, "aligned")]:
            assert sweep(v.units, offsets, 1000, step) == pmfs[v.code][mode], v.code
        checks = data["checks"][v.code]
        series = (alt.get(v.code) or checks.get("qq", [None, []]))[1]
        op = {row[0]: D(row[1]) for row in series}.get(v.listing)
        if op is not None:
            assert abs(op - D(str(v.open))) <= D(".001")
            checked += 1
        else:
            opening.append(v.code)
            op = D(str(v.open))
        t = (date.fromisoformat(v.listing) - date.fromisoformat(v.pay)).days
        diff = op * 10 * D(".9985") - 1000 - D(20 * t) / 365
        delta = diff * 1000 * v.wins / v.units
        value += delta
        assert abs(float(delta) - v.expected) < 1e-8
    assert abs(float(value) - r["simulation"]["all"]["net"]) < 1e-8
    detail = {}
    for k, a in r["simulation"].items():
        e = z if k == "all" else z[z["sub"].str.startswith(k)]
        pmf = np.ones(1)
        for code in e.code:
            c = pmfs[code]["starts"]
            pmf = np.convolve(pmf, np.array(c) / sum(c))
        assert abs(pmf.sum() - 1) < 1e-10 and abs(pmf[0] - a["noHit"]) < 1e-10
        assert abs(a["avg"] - a["theory"]) <= 5 * a["se"]
        assert abs(a["zero"] - pmf[0]) <= 5 * np.sqrt(pmf[0] * (1 - pmf[0]) / 100000)
        assert abs(sum(j * v for j, v in enumerate(pmf)) - e.mu.sum()) < 1e-9
        detail[k] = {
            "hitCounts": pmf.tolist(),
            "multiChance": 1 - prod(1 - e.multi),
            "expectDiff": a["avg"] - a["theory"],
        }
    details = {
        "unmatched": len(unpaired),
        "verified": checked,
        "missing": opening,
        "cash": float(value),
        "periods": detail,
    }
    write(HERE / "audit.json", details)
    print(checked, opening, value)


if __name__ == "__main__":
    verify()
