"""Optional source check. Reconstruct signals by time-of-day with scalar arithmetic."""

from statistics import median

import numpy as np
import pandas as pd

from data204 import CODES, END, PANEL, START, TAPE, raw_path


def replay(k, tapes, rows):
    raw = pd.read_parquet(raw_path(k))
    raw = raw[(raw.timestamp >= START) & (raw.timestamp <= END + " 23:59:59")]
    ts = raw.timestamp
    minutes = ts.dt.hour * 100 + ts.dt.minute
    numeric = (
        raw[["open", "high", "low", "close", "volume", "turnover"]]
        .mul([1000, 1000, 1000, 1000, 1, 100])
        .round()
        .astype("int64")
    )
    slices = (
        numeric[minutes.between(1416, 1425) | minutes.between(1436, 1455)]
        .to_numpy()
        .reshape(-1, 30, 6)
    )
    assert np.array_equal(slices, tapes[k][-len(slices) :])
    agg = numeric[minutes.between(935, 1430)]
    prev = []
    count = 0
    days = agg.groupby(ts.dt.normalize())
    assert len(days) == len(rows)
    for (stamp, g), r in zip(days, rows.itertuples()):
        assert stamp.date().isoformat() == r.date and len(g) == 206
        total = pairs = up = down = u = d = vu = vd = 0
        last = None
        for idx, (o, h, l, c, v, z) in enumerate(g.itertuples(index=False, name=None)):
            valid = (
                v > 0
                and 0 < l <= c <= h
                and l <= o <= h
                and l - 1 <= 10 * z / v <= h + 1
            )
            if not idx:
                first = valid
                assert c == r.p0
            elif valid:
                total += z
                if last is not None:
                    pairs += 1
                    if c > last:
                        up += 1
                        u += c - last
                        vu += z
                    elif c < last:
                        down += 1
                        d += last - c
                        vd += z
            last = c if valid else None
        assert (total, pairs, up, down, u, d, vu, vd, c) == (
            r.amount,
            r.pairs,
            r.nu,
            r.nd,
            r.u,
            r.d,
            r.vu,
            r.vd,
            r.p1,
        )
        hist = [v for v in prev[-20:] if v]
        ok = (
            first
            and valid
            and pairs >= 150
            and min(up, down) >= 10
            and len(prev) >= 20
            and len(hist) >= 18
            and (k, r.date) != ("510500", "2022-08-26")
        )
        assert ok == r.eligible
        flag = "-"
        if ok and c < r.p0 and total >= median(hist):
            if vd * u > vu * d:
                flag = "L"
            elif vd * u < vu * d:
                flag = "H"
        assert flag == r.signal
        count += 1
        prev.append(total)
    return count


if __name__ == "__main__":
    x = pd.read_csv(PANEL, dtype={"asset": str})
    with np.load(TAPE) as z:
        for code in CODES:
            print(code, replay(code, z, x[x.asset.eq(code)]))
