"""Post-result range conditioning and alternate scoring by direct fraction comparisons."""

from collections import Counter
from fractions import Fraction

import numpy as np
import pandas as pd

from volume245 import (
    BUCKETS,
    CLOCK,
    HERE,
    PREV,
    RULES,
    B,
    I,
    J,
    archive,
    pairs,
    parse,
    save,
    shuffle,
    valid,
)


def direct(bars):
    x = [bars[k] for k in CLOCK[1:-1]]
    if not all(map(valid, x)):
        return 0, 0
    a = b = 0
    for i, (o, h, l, c, v, _) in enumerate(x):
        for j, (op, hi, lo, cl, vol, _) in enumerate(x[:i]):
            if (i + 1) // 6 != (j + 1) // 6:
                continue
            sign = int(v > vol) - int(v < vol)
            if c > o and cl < op:
                a += sign
            if c < o and cl > op:
                a -= sign
            f = (
                Fraction(round(100 * (c - l)), round(100 * (h - l)))
                if h > l
                else Fraction(1, 2)
            )
            g = (
                Fraction(round(100 * (cl - lo)), round(100 * (hi - lo)))
                if hi > lo
                else Fraction(1, 2)
            )
            b += sign * ((f > g) - (f < g))
    return a, b


def condition(bars, rng):
    data = pairs(bars)
    if data is None:
        return np.zeros((2, 2, B + 1), bool), 0
    v, a, b = data
    span = np.array([round(100 * (bars[t][1] - bars[t][2])) for t in CLOCK[1:-1]])
    ordered = [s[np.argsort(span[s], kind="stable")] for s in BUCKETS]
    left, right = np.vstack([g[: len(g) // 2 * 2].reshape(-1, 2) for g in ordered]).T
    eq = span[left] == span[right]
    swap = rng.integers(2, size=(B, len(left)), dtype=np.int8).astype(bool)
    res = []
    for mask in (swap, swap & eq):
        vv = np.tile(v, (B + 1, 1))
        rows, cols = np.where(mask)
        vv[rows + 1, left[cols]] = v[right[cols]]
        vv[rows + 1, right[cols]] = v[left[cols]]
        sign = np.sign(vv[:, I] - vv[:, J]).astype("int16")
        res.append(np.stack([a, b]).astype("int16") @ sign.T > 0)
    return np.stack(res), int(eq.sum())


def problem(bar):
    if not bar:
        return "missing"
    o, h, l, c, v, amt = bar
    if v <= 0 or amt <= 0:
        return "no_turnover"
    if not (0 < l <= min(c, o) <= max(c, o) <= h):
        return "ohlc"
    return "vwap"


def main():
    rng = np.random.default_rng(2451)
    sig = pd.read_csv(HERE / "signals.csv.gz", dtype={"code": str})
    cubes = []
    bad = []
    equal = 0
    for r, (code, day, _, raw) in zip(
        sig.itertuples(), sorted(archive(), key=lambda x: (x[1], x[0])), strict=True
    ):
        bars = parse(raw, day)
        assert (r.code, r.day) == (code, day) and (r.A, r.B) == direct(bars)
        assert set(bars) == set(CLOCK)
        for t in CLOCK[1:-1]:
            if not valid(bars[t]):
                bad.append([code, day, t, problem(bars[t])])
        y, n = condition(bars, rng)
        cubes.append(y)
        equal += n
    save("invalid.csv.gz", pd.DataFrame(bad, columns=["code", "day", "end", "reason"]))
    m = np.stack(cubes)
    e = pd.read_csv(
        PREV / "events.csv.gz",
        dtype={"code": str},
        usecols=["book", "code", "day", "O_main"],
        float_precision="round_trip",
    ).merge(sig, on=["code", "day"], validate="m:1")
    out = {
        "bad_bars": dict(Counter(r[-1] for r in bad)),
        "same_span": equal,
        "pairs": int(sig.valid.sum()) * sum(len(g) // 2 for g in BUCKETS),
    }
    rows = []
    for key in RULES:
        z = e[e.book == key[0]]
        side = "AB".index(key[1])
        t = z[z.valid]
        record = {"valid": len(t), "valid_only": shuffle(t, m[:, 0, side])[0]}
        for j, name in enumerate(["near", "exact"]):
            mask = m[:, j, side]
            choices = mask[z.idx].sum(axis=0)
            edge = shuffle(z, mask)
            assert np.array_equal(mask[:, 0], sig[key[1]] > 0)
            record[name] = {
                "counts": np.quantile(choices[1:], [0.025, 0.5, 0.975]).tolist(),
                "edge": np.quantile(edge[1:], [0.025, 0.5, 0.975]).tolist(),
                "ge": (edge[1:] >= edge[0] - 1e-14).mean(),
            }
            rows.append(
                pd.DataFrame(
                    {
                        "rule": key,
                        "method": name,
                        "draw": np.arange(B + 1),
                        "k": choices,
                        "edge": edge,
                    }
                )
            )
        out[key] = record
    save("range.json", out)
    save("range.csv.gz", pd.concat(rows))


if __name__ == "__main__":
    main()
