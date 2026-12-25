"""Optional independent timestamp, feature and amount checks from raw parquet."""

import numpy as np
import pandas as pd

from data205 import CODES, EARLY, HERE, PANEL, daily, data204, read


def interval(bars):
    v = [0, 0]
    n = [0, 0]
    money = []
    pairs = 0
    prev = None
    for j, (o, h, l, c, volume, z) in enumerate(bars):
        ok = (
            0 < l <= c <= h
            and l <= o <= h
            and volume > 0
            and l - 1 <= z * 10 / volume <= h + 1
        )
        if not j:
            first = ok
        if prev and ok:
            pairs += 1
            if c != prev:
                idx = int(c < prev)
                n[idx] += 1
                v[idx] += z
                money.append(z)
        prev = c if ok else None
    return [
        bool(first and ok and pairs >= 0.8 * (len(bars) - 1) and min(n) >= 5),
        pairs,
        bars[0][3],
        c,
        *v,
        *n,
    ], [n[1], sorted(money)]


def main():
    ds, _, _ = daily()
    sig = read(HERE / "signals.json.gz")
    amounts = read(HERE / "amounts.json.gz")
    panel = pd.read_csv(PANEL, dtype={"asset": str})
    seen = 0
    with np.load(EARLY) as tape:
        for k in CODES:
            x = pd.read_parquet(data204.raw_path(k))
            x = x[(x.timestamp >= ds[0]) & (x.timestamp <= ds[-1] + " 23:59:59")]
            hm = x.timestamp.dt.hour * 100 + x.timestamp.dt.minute
            nums = (
                x[["open", "high", "low", "close", "volume", "turnover"]]
                .mul([1000, 1000, 1000, 1000, 1, 100])
                .round()
                .astype("int64")
            )
            first = nums[hm.between(1306, 1325)].to_numpy().reshape(-1, 20, 6)
            assert np.array_equal(first, tape[k][-len(first) :])
            groups = nums[hm.between(935, 1430)].groupby(x.timestamp.dt.normalize())
            rows = panel[panel.asset.eq(k)]
            assert len(rows) == len(groups)
            for j, ((date, g), r) in enumerate(
                zip(groups, rows.itertuples(index=False, name=None))
            ):
                d = date.date().isoformat()
                assert r[-1] == d and len(g) == 206
                a = g.to_numpy().tolist()
                x1, m1 = interval(a[:116])
                x2, m2 = interval(a[115:])
                if j < 20 or (k, d) == ("510500", "2022-08-26"):
                    x1[0] = False
                assert x1 + x2 == list(r[:-2])
                if d in amounts and sig[d]["asset"] == k:
                    assert [m1, m2] == amounts[d]
                    seen += 1
            print(k, len(rows))
    assert seen == len(amounts)
    print("amounts", seen)


if __name__ == "__main__":
    main()
