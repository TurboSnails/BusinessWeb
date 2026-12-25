"""Independent 2022 scalar ranking and cash-return calculations for the frozen plan."""

import hashlib
import json
from collections import defaultdict

import numpy as np
import pandas as pd

from leader219 import HERE, Market, industry, raw_tape, save


def calc_return(m, t, j):
    start = t + 1
    if not m.buy[start, j]:
        return 0.0, 0.0, 1
    due = t + 6
    sell = next((i for i in range(due, due + 21) if m.next_sell[i, j] == i), None)
    if sell is None:
        end = m.close_ff[due + 20, j]
        received = end
    else:
        end = m.o[sell, j]
        received = end * (1 - m.slip[sell, j] - m.rs[sell])
    entry = m.o[start, j]
    return (
        end / entry - 1,
        received / (entry * (1 + m.slip[start, j] + m.rb[start])) - 1,
        2 if sell is None else 0,
    )


def main():
    m = Market()
    assert m.days[-1] < pd.Timestamp("2023-11-01")
    tset = np.flatnonzero(m.days.year == 2022)
    ind, _, labels, _ = industry(m, np.union1d(tset, tset - 1))
    v, _ = raw_tape(m)
    delta = {}
    means = {}
    raw = {}
    for day in range(tset[0] - 61, tset[-1] + 1):
        good = np.isfinite(v[day - 1] + v[day]) & (m.c[day] > 0) & (m.c[day - 1] > 0)
        r = m.c[day] / np.where(good, m.c[day - 1], np.nan) - 1
        means[day] = r[good & m.pool[day]].mean()
        raw[day] = r
        delta[day] = r - means[day]
    table = {}
    signals = {}
    for t in tset:
        groups = defaultdict(list)
        for j in np.flatnonzero(m.pool[t - 1]):
            if ind[t - 1, j] >= 0:
                groups[ind[t - 1, j]].append(j)
        for sector, universe in groups.items():
            if len(universe) < 9:
                continue
            k = max(universe, key=lambda j: m.cap[t - 1, j])
            r = raw[t]
            if not abs(r[k]) >= 0.05 - 1e-10 or m.amt[t, k] / m.adv[t, k] < 1.5 - 1e-10:
                continue
            all_now = [
                j
                for j in universe
                if m.pool[t, j]
                and ind[t, j] == sector
                and min(m.amt[t - 1, j], m.amt[t, j]) > 0
                and np.isfinite(r[j])
            ]
            if k not in all_now or len(all_now) < 9:
                continue
            all_now.remove(k)
            direction = int(np.sign(r[k]))
            if (r[k] - np.mean(r[all_now])) * direction < 0.03 - 1e-10:
                continue
            table[t, labels[sector]] = (m.codes[k], direction, len(all_now))
            scores = defaultdict(list)
            for j in all_now:
                if (r[k] - r[j]) * direction < 0.02 - 1e-10:
                    continue
                values = [
                    (delta[i - 1][k], delta[i][j])
                    for i in range(t - 60, t)
                    if np.isfinite(delta[i - 1][k] + delta[i][j])
                ]
                if len(values) < 45:
                    continue
                x, y = zip(*values, strict=True)
                if min(np.std(x), np.std(y)) == 0:
                    continue
                cor = np.corrcoef(x, y)[0, 1]
                scores["L" if r[j] <= means[t] + 1e-10 else "F"].append(
                    (-round(float(cor), 12), j, cor, len(x))
                )
            for name, items in scores.items():
                if len(items) < 3:
                    continue
                items.sort()
                for letter, (_, j, cor, n) in [("H", items[0]), ("B", items[-1])]:
                    signals[t, labels[sector], name + letter] = (
                        m.codes[j],
                        cor,
                        n,
                        direction,
                        calc_return(m, t, j) if direction > 0 else None,
                    )
    z = pd.read_csv(HERE / "triggers.csv.gz", dtype={"leader": str})
    z = z[z.date.str.startswith("2022")]
    assert len(z) == len(table)
    for r in z.itertuples():
        assert table[r.t, r.sector] == (r.leader, r.side, r.count)
    e = pd.read_csv(HERE / "events.csv.gz", dtype={"code": str})
    e = e[e.date.str.startswith("2022")]
    assert len(e) == len(signals)
    for r in e.itertuples():
        code, corr, n, side, legs = signals[r.t, r.sector, r.rule]
        assert (
            r.code == code
            and r.side == side
            and r.obs == n
            and abs(r.score - corr) < 1e-11
        )
        if side > 0:
            np.testing.assert_allclose(
                legs, [r.gross, r.net, r.status], rtol=0, atol=1e-12
            )
    rows = [list(k) + [s[0]] for k, s in sorted(signals.items())]
    check = {
        "n": len(table),
        "picks": len(signals),
        "traded": sum(s[3] > 0 for s in signals.values()),
        "digest": hashlib.sha256(json.dumps(rows, default=int).encode()).hexdigest(),
    }
    print(check)
    save("verify.json", check)


if __name__ == "__main__":
    main()
