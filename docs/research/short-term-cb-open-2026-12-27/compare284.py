"""Attribute the decline against non-events of the same bond in that month."""

import sys
from collections import Counter, defaultdict

import numpy as np

from bars284 import inspect
from path284 import DS, HERE, IX, NEW, U, m, market, replay, signals

sys.path.insert(0, str(HERE.parent / "short-term-cb-fill-2026-12-25"))
from fetch199 import fetch


def clock_check(base):
    sig = signals()
    groups = m.read(HERE / "groups.json.gz")
    samples = defaultdict(list)
    for r in base:
        d, k = r["day"], r["code"]
        prev = m.mill(sig[d, k][1])
        a, b = ((7, 15) if k.startswith("11") else (9, 11)) if d < NEW else (8, 12)
        lo, hi = (prev * a + 5) // 10, (prev * b + 5) // 10
        x = r["open"]
        state = "outside" if x < lo or x > hi else "edge" if x in (lo, hi) else "inside"
        samples[state].append([r["id"], x, lo, hi, r["net"]])
    compare = {}
    for h in (84, 85):
        t = replay(groups, h, h)
        compare[h] = {
            r["id"]: [r["id"], status, p / 1e7, cap / 1000]
            for r, status, p, cap, _ in t
        }
    changed = {
        k: [compare[h].get(k) for h in (84, 85)]
        for k in sorted(set(compare[84]) | set(compare[85]))
        if any(k not in compare[h] for h in (84, 85))
        or compare[84][k][1] != compare[85][k][1]
    }
    return {
        "bands": {key: [len(z), sum(x[-1] for x in z)] for key, z in samples.items()},
        "flagged": samples.get("outside", []) + samples.get("edge", []),
        "changed": changed,
    }


def control_days(base):
    pos = {b["day"][:7]: b for b in m.read(U / "books.json.gz")["P"]}
    q = market()[1]
    sig = signals()
    daily = {}
    for r in base:
        k, d = r["code"], r["day"]
        b = pos[d[:7]]
        assert k in b["base"]
        for day in DS[IX[b["day"]] + 1 : IX[b["end"]]]:
            if (day, k) in sig or day not in q[k]:
                continue
            a, c, v = q[k][day]
            daily[day + "-" + k] = {
                "day": day,
                "code": k,
                "open": m.mill(a),
                "close": m.mill(c),
                "vol": v,
            }
    return daily


def pack(daily):
    by = defaultdict(list)
    for x in daily.values():
        by[x["code"]].append(x["day"])
    hourly = m.read(HERE / "bars.json.gz")
    out = {}
    for k, ds in sorted(by.items()):
        z = fetch((60, k, sorted(ds)))
        assert z["sha256"] == hourly["60-" + k]["sha256"]
        out[k] = z
    m.write(HERE / "control-bars.json.gz", out)


def split(r):
    a, b, c, d = (r[k] for k in ("open", "late", "early", "close"))
    return np.array([a - b, b - c, c - d, a - d]) * 100 / a


def avg(sample):
    if not sample:
        return {"n": 0}
    x = np.array([t["target"] for t in sample])
    y = np.array([t["avg"] for t in sample])
    delta = x - y
    assert np.allclose(delta[:, :3].sum(axis=1), delta[:, 3])
    month = np.array(
        [(int(t["id"][:4]) - 2018) * 12 + int(t["id"][5:7]) - 2 for t in sample]
    )
    lo, length = (
        (54, 14) if min(month) >= 54 else (0, 54) if max(month) < 54 else (0, 68)
    )
    rng = np.random.default_rng(284)
    picks = (
        lo
        + (
            (rng.integers(length, size=(19999, (length + 3) // 4, 1)) + np.arange(4))
            % length
        ).reshape(19999, -1)[:, :length]
    )
    sums = np.zeros((68, 5))
    np.add.at(sums, month, np.column_stack((delta, np.ones(len(month)))))
    totals = sums[picks].sum(axis=1)
    ok = totals[:, 4] > 0
    ci = np.quantile(totals[ok, :4] / totals[ok, 4:], [0.025, 0.975], axis=0)
    return {
        "n": len(sample),
        "bonds": len({t["id"][-6:] for t in sample}),
        "months": len(set(month)),
        "pool": len({k for t in sample for k in t["ids"]}),
        "n_pairs": sum(len(t["ids"]) for t in sample),
        "target": x.mean(axis=0).tolist(),
        "other": y.mean(axis=0).tolist(),
        "diff": delta.mean(axis=0).tolist(),
        "ci": ci.T.tolist(),
        "draws": int(ok.sum()),
    }


def main():
    base = m.read(HERE / "base.json.gz")
    data = [t for t in m.read(HERE / "trades.json.gz")["60"] if t["status"] == "ok"]
    daily = control_days(data)
    if "--pack" in sys.argv:
        pack(daily)
    bars = m.read(HERE / "control-bars.json.gz")
    bank = defaultdict(dict)
    flags = Counter()
    for key, r in daily.items():
        k, d = r["code"], r["day"]
        t = inspect(
            dict(
                r,
                id=key,
                net=0,
                flag="control",
                n=1,
                lo=0,
                hi=10**9,
                before=100000 * 10**7,
            ),
            60,
            bars[k]["days"][d],
        )
        flags[t["status"]] += 1
        if t["status"] == "ok":
            bank[k, d[:7]][key] = split(t)
    paired = []
    for t in data:
        z = bank[t["code"], t["day"][:7]]
        if z:
            paired.append(
                {
                    "id": t["id"],
                    "target": split(t).tolist(),
                    "avg": np.mean(list(z.values()), axis=0).tolist(),
                    "ids": sorted(z),
                }
            )
    remove = [
        t["id"]
        for t in sorted((x for x in base if x["day"] >= NEW), key=lambda x: -x["net"])[
            :2
        ]
    ]
    new = [t for t in paired if t["id"] >= NEW]
    result = {
        "clock": clock_check(base),
        "flags": dict(flags),
        "removed": remove,
        "all": avg(paired),
        "old": avg([t for t in paired if t["id"] < NEW]),
        "new": avg(new),
        "ex": avg([t for t in paired if t["id"] not in remove]),
        "newex": avg([t for t in new if t["id"] not in remove]),
    }
    print(result["clock"]["bands"], result["clock"]["changed"], flags, remove)
    for k in ["all", "old", "new", "ex", "newex"]:
        print(
            k,
            result[k]["n"],
            np.round(result[k]["diff"], 3),
            np.round(result[k]["ci"], 3),
        )
    m.write(HERE / "pairs.json.gz", paired)
    m.write(HERE / "compare.json", result)


if __name__ == "__main__":
    main()
