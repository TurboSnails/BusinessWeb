"""Independent schedule, matching, calendar variance and cash reconstruction."""

import itertools
import json
from collections import Counter
from datetime import date
from statistics import mean

import numpy as np

from fetch307 import ROOT
from run307 import read


def check(x, y):
    assert abs(x - y) < 1e-10, (x, y)


def label(x):
    return 0 if x < "2018-02-28" else (1 if x < "2023" else 2)


def direct(series, days, i, cost=10, wait=0):
    buy = series[days[i + wait + 1]][0]
    sell = series[days[i + wait + 5]][3]
    return ((sell - buy) * 10000 - (sell + buy) * cost) / (buy * (10000 + cost))


def match(i, side, pool, feat):
    def dist(j):
        return sum((x - y) ** 2 for x, y in zip(feat[i], feat[j], strict=True))

    candidates = sorted(
        (j for j in pool if 6 <= abs(i - j) <= 252 and side[i] * side[j] < 0),
        key=lambda j: (dist(j), j),
    )

    def choose(prior):
        ids = []
        for j in candidates:
            if prior and j >= i:
                continue
            if all(abs(j - k) > 5 for k in ids):
                ids.append(j)
            if len(ids) == 3:
                break
        return ids

    return choose(False), choose(True)


def audit():
    v = read("spot")
    vx = read("vx")
    reports = json.loads((ROOT / "results.json").read_text())
    events = read("events")
    books = read("books")
    funds = read("funds")
    ds = sorted(v)
    side = {}
    basis = {}
    features = {}
    out = {"nav": {}, "rules": {}}
    for k, f in funds.items():
        bars = f["ohlcv"]
        nav = f["nav"]
        errors = {}
        for prev, d in itertools.pairwise(ds):
            assert abs(nav[d][1] / nav[prev][0] - 1) < 0.00001
            errors[d] = bars[d][3] / bars[prev][3] - nav[d][0] / nav[d][1]
        modern = {d: e for d, e in errors.items() if label(d)}
        out["nav"][k] = {
            group: {d: z[d] for d in sorted(z, key=lambda d: -abs(z[d]))[:5]}
            for group, z in [("all", errors), ("current", modern)]
        }
    check(round(funds["SVXY"]["ohlcv"]["2018-02-05"][3] / 2, 2), 71.82)
    check(round(funds["SVXY"]["nav"]["2018-02-05"][0] / 2, 2), 3.96)
    valid = {0: [], 1: [], 2: []}
    for i, r in enumerate(read("curve")):
        s = ds[i]
        front, back = sorted(x for x in vx if x > s)[:2]
        assert (s, front, back) == (r["date"], r["front"], r["next"])
        x, y = [vx[d]["settle"][s] for d in [front, back]]
        assert (v[s], x, y) == (r["spot"], r["f1"], r["f2"])
        side[i] = y - x
        basis[i] = x - v[s]
        if i and i + 6 < len(ds) and label(s) == label(ds[i + 6]):
            valid[label(s)].append(i)
            features[i] = [
                v[s] * 0.2,
                (v[s] / v[ds[i - 1]] - 1) * 20,
                (date.fromisoformat(front) - date.fromisoformat(s)).days * 0.1,
            ]
    peers = {
        i: match(i, side, g, features) for g in valid.values() for i in g if side[i]
    }
    for k, rows in events.items():
        sym = "SVXY" if k[0] == "S" else "VIXY"
        bars = funds[sym]["ohlcv"]
        mult = 1 if k[0] == "S" else -1
        ref = reports[k]
        want = [
            i
            for g in valid.values()
            for i in g
            if mult * side[i] > 0
            and (
                len(k) == 1
                or (mult * basis[i] > 0 if k.endswith("agree") else mult * basis[i] < 0)
            )
        ]
        assert want == [r["i"] for r in rows]
        for r in rows:
            i = r["i"]
            assert [ds[i], ds[i + 1], ds[i + 5]] == [r["signal"], r["buy"], r["sell"]]
            check(r["net"], direct(bars, ds, i))
            check(r["gross"], direct(bars, ds, i, 0))
            group, old = peers[i]
            assert (group, old) == (r["match"], r["past"])
            if len(group) == 3:
                for metric, c, w in [
                    ("diff", 10, 0),
                    ("double", 20, 0),
                    ("delay", 10, 1),
                ]:
                    check(
                        r[metric],
                        direct(bars, ds, i, c, w)
                        - mean(direct(bars, ds, j, 0, w) for j in group),
                    )
            if len(old) == 3:
                check(
                    r["prior"],
                    direct(bars, ds, i) - mean(direct(bars, ds, j, 0) for j in old),
                )
        main = [r for r in rows if label(r["signal"])]
        matched = [r for r in main if "diff" in r]
        for g, mode in [(main, "raw"), (matched, "relative")]:
            score = np.zeros(len(ds))
            mu = mean(r["net"] for r in g)
            if mode == "relative":
                base = mean(r["ref"] for r in g)
            for r in g:
                score[r["i"]] += r["net"] - mu
                if mode == "relative":
                    for j in r["match"]:
                        score[j] += (base - direct(bars, ds, j, 0)) / 3
            check(
                np.linalg.norm(np.convolve(score, np.ones(21))) / np.sqrt(21) / len(g),
                ref[mode]["se"],
            )
        taken = {}
        last = -1
        nav = 1.0
        peak = 1.0
        dd = 0.0
        for r in main:
            i = r["i"]
            if i <= last:
                continue
            last = i + 4
            path = [
                nav
                * (1 + 0.1 * (((bars[d][3] * 999) / (bars[r["buy"]][0] * 1001)) - 1))
                for d in ds[i + 1 : i + 6]
            ]
            for mark in path:
                peak = max(peak, mark)
                dd = min(dd, mark / peak - 1)
            taken[i] = path
            nav = path[-1]
        check(dd, ref["dd"])
        check(nav - 1, ref["gain"])
        assert len(taken) == len(books[k]["orders"])
        for i, path in books[k]["orders"]:
            for x, y in zip(path, taken[i], strict=True):
                check(x, y)
        selected = [r for r in main if r["i"] in taken]
        skipped = [r for r in main if r["i"] not in taken]
        out["rules"][k] = {
            "entered": mean(r["net"] for r in selected),
            "missed": mean(r["net"] for r in skipped),
            "top5removed": mean(sorted(r["net"] for r in main)[:-5]),
            "maxReuse": max(Counter(j for r in matched for j in r["match"]).values()),
            "annual": {
                year: {
                    "n": len(g),
                    "net": mean(r["net"] for r in g),
                    "orders": sum(r["i"] in taken for r in g),
                }
                for year in sorted({r["buy"][:4] for r in main})
                if (g := [r for r in main if r["buy"].startswith(year)])
            },
        }
    (ROOT / "audit.json").write_text(json.dumps(out, indent=2, allow_nan=False) + "\n")
    for k, r in out["rules"].items():
        print(
            k,
            [round(r[m] * 100, 3) for m in ["entered", "missed", "top5removed"]],
            r["maxReuse"],
        )


if __name__ == "__main__":
    audit()
