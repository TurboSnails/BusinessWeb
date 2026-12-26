"""Independent PLAN.md replication for 2022 signals in 600xxx, before controls."""

import hashlib
import json
import sys
from pathlib import Path

import numpy as np
import pandas as pd

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parents[1] / "short-term-volume-2026-12-25"))
from l173 import raw_tape
from scan import CUT, Market

EPS = 1e-10
LIMIT = pd.Timestamp("2023-11-01")


def valid(o, c, v):
    # raw_tape masks suspension and invalid raw O/C or volume with NaN.
    return (o > 0) & (c > 0) & (v > 0) & np.isfinite(v)


def market_down(pool_d, o, c, v):
    """Two rows D-1,D for every security. Only D requires pool membership."""
    use = pool_d & valid(o, c, v).all(axis=0)
    return use.any() and (c[1, use] / c[0, use] - 1).mean() <= -0.015 + EPS


def p2(v, sign, end):
    # end is exclusive, measured from the start of the 60-session block.
    bars = slice(end - 10, end)
    volume = v[bars]
    delta = volume - v[end - 11 : end - 1]
    bull, bear = sign[bars] == 1, sign[bars] == -1
    u, d = bull.sum(0), bear.sum(0)
    return (
        (u >= 3)
        & (d >= 3)
        & (3 * (bull & (delta > 0)).sum(0) >= 2 * u)
        & (3 * (bear & (delta < 0)).sum(0) >= 2 * d)
        & (10 * (volume * bull).sum(0) * d >= 13 * (volume * bear).sum(0) * u)
    )


def rules(o, c, v, sign, drop):
    """Columns are stocks, oldest observation first, T is row 59."""
    ready = valid(o, c, v).all(0)
    up, down = sign == 1, sign == -1
    med_t = np.median(v[39:59], axis=0)
    med_i = np.median(v[36:56], axis=0)
    med_d = np.median(v[37:57], axis=0)
    mid = (o[56] + c[56]) / 2
    return {
        "L": ready
        & (c[40:].max(0) / c[40:].min(0) <= 1.12 + EPS)
        & (c[59] / c[:40].max(0) <= 0.85 + EPS)
        & p2(v, sign, 50)
        & p2(v, sign, 60),
        "M": ready
        & up[56]
        & (c[56] / o[56] >= 1.03 - EPS)
        & down[57]
        & down[58]
        & (c[57] / c[56] < 1 - EPS)
        & (c[58] / c[57] < 1 - EPS)
        & (c[57:59].min(0) / mid >= 1 - EPS)
        & up[59]
        & (c[59] / o[58] > 1 + EPS)
        & (v[56] >= 1.5 * med_i)
        & (v[57] < v[56])
        & (v[58] < v[57])
        & (v[59] > v[58]),
        "Z": ready
        & up[59]
        & (np.abs(c[59] / c[58] - 1) <= 0.01 + EPS)
        & p2(v, sign, 59)
        & (v[59] >= 2 * med_t),
        "R": ready
        & drop
        & down[57]
        & (np.abs(c[57] / c[56] - 1) <= 0.01 + EPS)
        & up[59]
        & (c[59] / c[57:59].max(0) > 1 + EPS)
        & (v[57] <= 0.75 * med_d)
        & (v[59] >= 1.5 * med_t)
        & (v[59] > v[58]),
    }


def summarize(m, hits):
    hits.sort()
    assert len(set(hits)) == len(hits)
    digest = hashlib.sha256()
    if not hits:
        return {"n": 0, "sha256": digest.hexdigest(), "gross": None, "net": None}
    t, j = np.asarray(hits).T
    for day, code in zip(m.days[t], m.codes[j]):
        assert day.year == 2022 and len(code) == 6 and code.startswith("600")
        digest.update(f"{day:%Y-%m-%d},{code}\n".encode())
    gross, net, _, status = m.legs(t, j, t + 6)
    assert np.isfinite([gross, net]).all() and (status != 3).all()
    assert (gross[status == 1] == 0).all() and (net[status == 1] == 0).all()
    return {
        "n": len(hits),
        "sha256": digest.hexdigest(),
        "gross": float(gross.mean()),
        "net": float(net.mean()),
    }


def replicate(m, tape):
    assert (
        m.days[-1] < LIMIT
        and m.days.is_monotonic_increasing
        and m.codes.is_monotonic_increasing
    )
    v, sign = tape
    subset = m.codes.str.startswith("600")
    hits = {key: [] for key in "LMZR"}
    for t in np.flatnonzero(m.days.year == 2022):
        pair = slice(t - 3, t - 1)
        drop = market_down(m.pool[t - 2], m.o[pair], m.c[pair], v[pair])
        stocks = np.flatnonzero(m.pool[t] & subset)
        window = slice(t - 59, t + 1)
        flags = rules(*(a[window, stocks] for a in (m.o, m.c, v, sign)), drop)
        for key, mask in flags.items():
            hits[key].extend((t, j) for j in stocks[mask])
    return {key: summarize(m, entries) for key, entries in hits.items()}


def test_rules():
    # Each column targets one rule, with thresholds at equality where possible.
    c = np.full((60, 4), 100.0)
    o, v = c.copy(), c.copy()
    c[0, 0] = 100 / 0.85
    for j, start in [(0, 40), (0, 50), (2, 49)]:
        o[start : start + 6, j] = [99, 101] * 3
        v[start : start + 6, j] = [130, 100] * 3
    v[39, 0] = 130  # first bull flat in volume, exactly two of three expand
    o[56:, 1] = [100, 103, 102, 101]
    c[56:, 1] = [103, 102, 101.5, 102.1]
    v[56:, 1] = [150, 130, 120, 121]
    c[59, 2], v[59, 2] = 101, 200
    c[57:, 3] = [99, 100, 101]
    v[57:, 3] = [75, 100, 150]

    def flags(drop=True):
        return rules(o, c, v, np.sign(c - o), drop)

    base = flags()
    assert all(base[k][i] for i, k in enumerate("LMZR"))
    assert not flags(False)["R"][3]
    v[0] = np.nan
    assert not any(x.any() for x in flags().values())
    v[0] = 100
    o[40, 0] = 100  # doji
    c[59, 1] = o[58, 1] * (1 + EPS / 2)
    v[59, 2] = 199
    v[58, 3] = 150
    fail = flags()
    assert all(not fail[k][i] for i, k in enumerate("LMZR"))

    # First stock flat, second down 3%, third would dilute the drop but was halted.
    x = np.full((2, 3), 100.0)
    y, volume = x.copy(), x.copy()
    y[1, 1], volume[0, 2] = 97, np.nan
    assert market_down(np.array([True, True, True]), x, y, volume)
    assert not market_down(np.array([True, False, True]), x, y, volume)


def save(m, tape):
    result = json.dumps(replicate(m, tape), indent=2, allow_nan=False) + "\n"
    (HERE / "replica.json").write_text(result, encoding="utf-8")
    print(result, end="")


if __name__ == "__main__":
    test_rules()
    if "--test-only" not in sys.argv:
        assert CUT <= LIMIT
        market = Market()
        save(market, raw_tape(market))
