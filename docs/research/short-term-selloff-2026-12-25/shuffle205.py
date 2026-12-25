"""Isolate the contribution of the allocation of turnover across minute directions."""

import sys

import numpy as np

from data205 import CODES, HERE, daily, data204, read, write
from stats205 import inputs

PATH = HERE / "amounts.json.gz"
N = 1999


def capture():
    ds = daily()[0]
    signals = read(HERE / "signals.json.gz")
    dist = {}
    for k in CODES:
        _, a = data204.source(k, ds)
        ok = data204.good(a)
        for i, d in enumerate(ds):
            s = signals.get(d)
            if not s or not s["shock"] or "W" not in s["flags"] or s["asset"] != k:
                continue
            out = []
            for start, end in [(5, 120), (120, 210)]:
                amounts = []
                down = 0
                for j in range(start + 1, end + 1):
                    if not (ok[i, j - 1] and ok[i, j]):
                        continue
                    if a[i, j, 3] != a[i, j - 1, 3]:
                        amounts.append(int(a[i, j, 5]))
                        down += int(a[i, j, 3] < a[i, j - 1, 3])
                out.append([down, sorted(amounts)])
            dist[d] = out
    write(PATH, {d: dist[d] for d in sorted(dist)})


def random_down(rng, segment):
    down, z = segment
    amounts = np.broadcast_to(z, (N, len(z)))
    return rng.permuted(amounts, axis=1)[:, :down].sum(axis=1).astype(object)


def describe(values, actual):
    return {
        "q": np.quantile(values, [0.025, 0.5, 0.975]).tolist(),
        "percentile": float((values <= actual).mean()),
    }


def main():
    dist = read(PATH)
    rng = np.random.default_rng(205)
    samples, _ = inputs()
    w = samples["W"]
    assert list(w.index) == list(dist) and w.excess.notna().all()
    R = w.index.isin(samples["R"].index)
    F = w.index.isin(samples["F"].index)
    count = []
    shuffle = []
    for am, pm in dist.values():
        count.append(pm[0] * len(am[1]) < am[0] * len(pm[1]))
        x = random_down(rng, am)
        y = random_down(rng, pm)
        shuffle.append(y * sum(am[1]) < x * sum(pm[1]))
    count = np.array(count)
    shuffle = np.stack(shuffle)
    result = {
        "cross": {
            str(f) + str(c): int(((F == bool(f)) & (count == bool(c))).sum())
            for f in (0, 1)
            for c in (0, 1)
        }
    }
    for name, values in [
        ("n", np.ones(len(w))),
        ("net", w.net.to_numpy() / len(samples["E"])),
        ("excess", w.excess.to_numpy() / len(samples["E"])),
    ]:
        actual = float(values[R & F].sum())
        result[name] = dict(
            actual=actual,
            equal=float(values[R & count].sum()),
            price=float(values[R].sum()),
            **describe((values[:, None] * (R[:, None] & shuffle)).sum(axis=0), actual),
        )
    write(HERE / "shuffle.json", result)
    print(result)


if __name__ == "__main__":
    if "--capture" in sys.argv:
        capture()
    main()
