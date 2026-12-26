"""Time-of-day conditioned candle and close-location concordance."""

import gzip
import json
import sys
from itertools import combinations
from pathlib import Path

import numpy as np
import pandas as pd

HERE = Path(__file__).resolve().parent
PREV = HERE.parent / "short-term-entry-clock-2026-12-26"
sys.path.insert(0, str(PREV))
from run243 import path, safe
from tape243 import CLOCK, archive, lib, parse, valid

RULES = [a + b for a in "GEU" for b in "AB"]
BUCKETS = [np.arange(max(1, 6 * i), min(47, 6 * i + 6)) - 1 for i in range(8)]
I, J = np.array([pair for b in BUCKETS for pair in combinations(b, 2)]).T
B = 999


def save(name, d):
    if name.endswith(".gz"):
        data = gzip.compress(d.to_csv(index=False).encode(), mtime=0)
    else:
        data = (json.dumps(safe(d), allow_nan=False, indent=2) + "\n").encode()
    (HERE / name).write_bytes(data)


def pairs(bars):
    if set(bars) != set(CLOCK) or not all(valid(bars[t]) for t in CLOCK[1:-1]):
        return None
    x = np.array([bars[t] for t in CLOCK[1:-1]])
    p = x[:, :4] * 100
    assert np.max(np.abs(p - p.round())) < 1e-5
    o, h, l, c = p.round().astype("int64").T
    side = np.sign(c - o)
    a = ((side[I] - side[J]) * (side[I] * side[J] == -1)) // 2
    num = np.where(h > l, c - l, 1)
    den = np.where(h > l, h - l, 2)
    b = np.sign(num[I] * den[J] - num[J] * den[I])
    return x[:, 4], a, b


def compute(data, rng):
    if data is None:
        return np.zeros((2, B + 1), dtype=np.int16)
    v, a, b = data
    vv = np.tile(v, (B + 1, 1))
    for bucket in BUCKETS:
        vv[1:, bucket] = rng.permuted(vv[1:, bucket], axis=1)
    signed = np.sign(vv[:, I] - vv[:, J]).astype(np.int16)
    return np.stack([a, b]).astype(np.int16) @ signed.T


def signals():
    rng = np.random.default_rng(245)
    records = []
    matrices = []
    for code, day, _buy, raw in sorted(archive(), key=lambda x: (x[1], x[0])):
        y = pairs(parse(raw, day))
        v = compute(y, rng)
        records.append(
            [
                code,
                day,
                len(records),
                y is not None,
                int(v[0, 0]),
                int(v[1, 0]),
                int(np.count_nonzero(y[1])) if y else 0,
                int(np.count_nonzero(y[2])) if y else 0,
            ]
        )
        matrices.append(v > 0)
    return pd.DataFrame(
        records,
        columns=["code", "day", "idx", "valid", "A", "B", "opposite", "different"],
    ), np.stack(matrices)


def shuffle(x, masks):
    # Exact first column is the observed outcome, all later columns permute volume.
    d = np.zeros(B + 1)
    for _, g in x.groupby("day"):
        y = g.O_main.to_numpy()
        d += ((y - y.mean())[:, None] * masks[g.idx]).sum(axis=0) / len(g)
    return d / x.day.nunique()


def delta(x, key, ref, mode="main"):
    g = x.groupby("day")
    y = x["O_" + mode]
    k = x[key] > 0
    w = g[key].transform(lambda a: (a > 0).mean()) if ref == "random" else 1.0
    return (y * (k.astype(float) - w)).groupby(x.day).mean()


def estimate(x, key, ref, days):
    d = delta(x, key, ref)
    y = lib.boot(d, pd.Series(1.0, index=d.index), days, 10)
    y["checks"] = {
        "early": d[d.index.year < 2022].mean(),
        "late": d[d.index.year >= 2022].mean(),
        "trim": d.drop(d.nlargest(10).index).mean(),
        "double": delta(x, key, ref, "double").mean(),
        "splitA": delta(x[x.split], key, ref).mean(),
        "splitB": delta(x[~x.split], key, ref).mean(),
    }
    return y


def assess(m, x, key, acc, full, mat):
    chosen = x[key] > 0
    filled = chosen & (x.O_qty > 0)
    g = x.groupby("day")
    n = g.size()
    k = chosen.groupby(x.day).sum()
    actual = x.O_main.where(chosen, 0).groupby(x.day).mean()
    allbuy = g.O_main.mean()
    r = estimate(x, key, "random", m.days)
    a = estimate(x, key, "all", m.days)
    picks = mat[x.idx].sum(axis=0)
    dv = shuffle(x, mat)
    assert picks[0] == chosen.sum() and abs(dv[0] - r["mean"]) < 1e-12
    assert np.allclose(actual - allbuy * k / n, delta(x, key, "random"))
    z = {
        "orders": len(x),
        "n_days": len(n),
        "selectable": ((k > 0) & (k < n)).sum(),
        "selected": chosen.sum(),
        "filled": filled.sum(),
        "win": (x.loc[filled, "O_main"] > 0).mean(),
        "net": actual.mean(),
        "all_net": allbuy.mean(),
        "random_net": (allbuy * k / n).mean(),
        "mean": r["mean"],
        "random": r,
        "all": a,
        "p": max(r["p_boot"], a["p_boot"]),
        "shuffle_interval": np.quantile(dv[1:], [0.025, 0.5, 0.975]).tolist(),
        "shuffle_counts": np.quantile(picks[1:], [0.025, 0.5, 0.975]).tolist(),
        "shuffle_ge": (dv[1:] >= dv[0] - 1e-14).mean(),
        "eligible": bool(
            ((k > 0) & (k < n)).sum() >= 50
            and filled.sum() >= 100
            and all(
                y["mean"] >= 0.001 and y["t_hac"] >= 3 and min(y["checks"].values()) > 0
                for y in [r, a]
            )
            and acc["nav"] > max(1e6, full["nav"])
            and acc["dd"] >= full["dd"]
            and not acc["open"]
        ),
    }
    return (
        z,
        pd.DataFrame(
            {
                "day": n.index,
                "n": n,
                "k": k,
                "net": actual,
                "random": allbuy * k / n,
                "all": allbuy,
            }
        ),
        pd.DataFrame({"draw": np.arange(B + 1), "selected": picks, "edge": dv}),
    )


def main():
    assert lib.CUT <= pd.Timestamp("2023-11-01")
    sig, masks = signals()
    save("signals.csv.gz", sig)
    x = pd.read_csv(
        PREV / "events.csv.gz",
        usecols=[
            "book",
            "code",
            "day",
            "t",
            "j",
            "slot",
            "split",
            "O",
            "O_main",
            "O_double",
            "O_qty",
            "limit",
            "op",
        ],
        dtype={"code": str},
        float_precision="round_trip",
    ).merge(sig, on=["code", "day"], validate="m:1")
    x.day = pd.to_datetime(x.day)
    assert len(x) == 1701 and x.day.max() < lib.CUT
    m = lib.Market()
    assert m.days.max() < lib.CUT
    old = json.loads((PREV / "results.json").read_text())
    stats, accounts, days, draws, paths, fills = {}, {}, [], [], [], []
    for k in "GEU":
        f = x[x.book == k]
        for key in "OAB":
            name = k + key
            order = f.copy()
            if key != "O":
                order["O"] = order.O & (order[key] > 0)
            result, b, c = path(m, order, "O")
            accounts[name] = result
            paths.append(c.assign(rule=name))
            fills.append(b.assign(rule=name))
            if key == "O":
                assert result == old["accounts"][name]
                continue
            z, day, sim = assess(
                m, f, key, result, accounts[k + "O"], masks[:, "AB".index(key)]
            )
            days.append(day.assign(rule=name))
            draws.append(sim.assign(rule=name))
            stats[name] = z
            print(name, z["selected"], z["filled"], z["mean"], flush=True)
    for k, p in lib.holm({k: a["p"] for k, a in stats.items()}).items():
        stats[k].update(holm=p, watch=bool(stats[k]["eligible"] and p <= 0.05))
    save(
        "results.json",
        {
            "valid": sig.valid.sum(),
            "both": ((sig.A > 0) & (sig.B > 0)).sum(),
            "tests": stats,
            "accounts": accounts,
        },
    )
    for name, data in [
        ("daily", days),
        ("paths", paths),
        ("fills", fills),
        ("shuffles", draws),
    ]:
        save(name + ".csv.gz", pd.concat(data))


if __name__ == "__main__":
    main()
