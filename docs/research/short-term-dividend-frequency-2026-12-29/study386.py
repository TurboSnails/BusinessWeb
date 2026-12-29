"""Calendar-averaged exact expectations and a conditional randomization of portfolio composition."""

import json
import math
from hashlib import sha256

import numpy as np
import pandas as pd
from positions386 import CYCLES, HERE, YEARS, prev, save

TESTS = ["U20", "UM", "D20", "DM"]
N = 10000
COLS = [
    "chance",
    "changed",
    "conflict",
    "net",
    "tax",
    "stress",
    "orders",
    "fills",
    "actions",
    "calendar",
]


def digest():
    src = [
        HERE / x
        for x in [
            "PLAN.md",
            "positions386.py",
            "study386.py",
            "pool.csv.gz",
            "signals.csv.gz",
        ]
    ]
    return sha256(
        prev.digest().encode() + b"".join(p.read_bytes() for p in src)
    ).hexdigest()


def miss(n, h):
    return math.comb(n - h, 10) / math.comb(n, 10)


def sample(rng, n, count):
    """Floyd's uniform k-subset construction, independently per row."""
    assert n >= 10
    picked = np.empty((count, 10), np.int32)
    for c, end in enumerate(range(n - 10, n)):
        x = rng.integers(end + 1, size=count)
        hit = (picked[:, :c] == x[:, None]).any(axis=1)
        picked[:, c] = np.where(hit, end, x)
    return picked


def aggregate(rounds):
    a = pd.DataFrame(rounds)
    r = {k: float(a[k].sum()) for k in COLS[3:]}
    r.update({k: 1 - float(a[k].prod()) for k in COLS[:3]})
    return r


def summary(phases, draws):
    a = pd.DataFrame(phases)
    z = np.concatenate(draws)
    out = a[COLS].mean().to_dict()
    out.update(
        {
            "simNet": float(z[:, 0].mean()),
            "simChance": float((z[:, 1] > 0).mean()),
            "loss": float((z[:, 0] < 0).mean()),
            "win": float((z[:, 0] > 0).mean()),
            "zero": float((z[:, 0] == 0).mean()),
            "phasePositive": int((a.net > 0).sum()),
            "phaseCount": len(a),
            "phaseMin": a.net.min(),
            "phaseMax": a.net.max(),
            "bp": out["net"] / 20,
        }
    )
    for k, q in zip(
        ["p01", "p05", "median", "p95", "p99"], [0.01, 0.05, 0.5, 0.95, 0.99]
    ):
        out[k] = float(np.quantile(z[:, 0], q))
    return out


def gate(s):
    return bool(
        s["net"] >= 200
        and s["stress"] > 0
        and s["conflict"] == 0
        and s["bad"] == 0
        and all(
            r["net"] > 0 and r["median"] > 0 and r["chance"] >= 0.5
            for r in s["annual"].values()
        )
    )


def calculate(pool, hits):
    rng = np.random.default_rng(386)
    phases = []
    tests = {}
    for u in ["U", "D"]:
        p = pool if u == "U" else pool[pool.D]
        signals = hits if u == "U" else hits[hits.D]
        keyed = {k: g.set_index(["buy", "code"]) for k, g in signals.groupby("cycle")}
        assert p.buy.nunique() == 720 and not p.duplicated(["buy", "code"]).any()
        stats = {s: [] for s in CYCLES}
        paths = {s: [] for s in CYCLES}
        for (year, phase), g in p.groupby(["year", "phase"]):
            assert g.buy.nunique() == 6
            rounds = {s: [] for s in CYCLES}
            pnl = {s: np.zeros((N, 2)) for s in CYCLES}
            for b, f in g.groupby("buy"):
                n = max(10, len(f))
                idx = sample(rng, n, N)
                for s in CYCLES:
                    sig = keyed[s]
                    x = (
                        sig.loc[b]
                        if b in sig.index.levels[0]
                        else sig.iloc[:0].droplevel("buy")
                    )
                    pos = pd.Index(f.code).get_indexer(x.index)
                    assert (pos >= 0).all() and (f.filled.to_numpy()[pos]).all()
                    assert (x.date == f["sell" + s].iloc[0]).all()
                    assert not f["overlap" + s].any()
                    act = int((~x.blocked).sum())
                    m = 10 / n
                    rounds[s].append(
                        {
                            "chance": miss(n, len(x)),
                            "changed": miss(n, act),
                            "conflict": miss(n, int(f["lateBase" + s].sum())),
                            "net": x.netYuan.sum() * m,
                            "tax": x.taxYuan.sum() * m,
                            "stress": x.stressYuan.sum() * m,
                            "orders": 10,
                            "fills": f.filled.sum() * m,
                            "actions": act * m,
                            "calendar": int(f["edge" + s].iloc[0]),
                        }
                    )
                    if len(x):
                        amounts = np.zeros(n)
                        amounts[pos] = x.netYuan.to_numpy()
                        pnl[s][:, 0] += amounts[idx].sum(axis=1)
                        amounts[pos] = 1
                        pnl[s][:, 1] += amounts[idx].sum(axis=1)
            for s in CYCLES:
                record = {
                    "rule": u + s,
                    "year": int(year),
                    "phase": int(phase),
                    **aggregate(rounds[s]),
                }
                phases.append(record)
                paths[s].append(pnl[s])
                stats[s].append(record)
        for s in CYCLES:
            r = summary(stats[s], paths[s])
            z = signals[signals.cycle == s]
            r.update(
                n=len(z),
                days=z.buy.nunique(),
                bad=int(z.bad.sum()),
                blocked=int(z.blocked.sum()),
                pool=len(p),
                filled=int(p.filled.sum()),
                baseBlocked=int(p["lateBase" + s].sum()),
                datesCross=int(p.drop_duplicates("buy")["edge" + s].sum()),
            )
            r["annual"] = {
                str(y): summary(
                    stats[s][20 * i : 20 * (i + 1)], paths[s][20 * i : 20 * (i + 1)]
                )
                for i, y in enumerate(YEARS)
            }
            r["watch"] = gate(r)
            tests[u + s] = r
    return tests, pd.DataFrame(phases)


def run():
    pool, hits = [
        pd.read_csv(HERE / f, dtype={"code": str, "cycle": str})
        for f in ["pool.csv.gz", "signals.csv.gz"]
    ]
    tests, phases = calculate(pool, hits)
    assert list(tests) == TESTS
    save(phases, "phases.csv.gz")
    (HERE / "results.json").write_text(
        json.dumps({"hash": digest(), "tests": tests}, indent=2, allow_nan=False) + "\n"
    )
    for k, r in tests.items():
        print(k, {c: round(v, 6) for c, v in r.items() if c != "annual"})


if __name__ == "__main__":
    run()
