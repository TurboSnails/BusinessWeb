"""Matched restarts and paired increments. Re-run cash allocation for each policy."""

from collections import defaultdict

import numpy as np

from replay251 import BOOKS, DAYS, HERE, RECENT, dump, prior, run, tapes

MAIN = "all-normal-15-100-keep"
LATE = "hour-strict-30-100-keep"
LEAVE = {"N": "MR", "M": "NR", "R": "NM"}


def series(book, months):
    by = defaultdict(lambda: np.zeros(2))
    for r in book["orders"]:
        if r["status"] == "fill":
            by[r["entry"][:7]] += [r["pnl"], r["pnl"] - r["benchmark"]]
    return np.array([by[d] for d in months])


def compare(data, results, idx):
    months = sorted({r[0][:7] for r in data["NMR"]["nav"]})
    base = series(data["NMR"], months)
    out = {}
    for leg, book in LEAVE.items():
        delta = base - series(data[book], months)
        diff = results["NMR"]["pnl"] - results[book]["pnl"]
        assert abs(delta[:, 0].sum() - diff) < 1e-5
        assert (
            abs(delta[:, 1].sum() - results["NMR"]["excess"] + results[book]["excess"])
            < 1e-5
        )
        self_pnl = results["NMR"]["by_leg"].get(leg, 0.0)
        x = delta[idx].mean(axis=1)
        out[leg] = {
            "diff": diff,
            "self": self_pnl,
            "other": diff - self_pnl,
            "mean": delta.mean(axis=0).tolist(),
            "ci": np.quantile(x, [0.025, 0.975], axis=0).T.tolist(),
            "months": dict(zip(months, delta.tolist(), strict=True)),
        }
    return out


def restart(arr, days, bp):
    months = sorted({d[:7] for d in days})[1:-1]
    paths = []
    for i in range(len(months) - 11):
        start, end = months[i], months[i + 11]
        ds = days[next(j for j, d in enumerate(days) if d[:7] == start) :]
        last = max(d for d in ds if d[:7] == end)
        pnl = {}
        closes = []
        for k in BOOKS:
            tr, nav = run(arr, ds, k, bp, until=last)
            pnl[k] = nav[-1][-1] - 1000000
            closes.extend(r["end"] for r in tr if "end" in r)
        paths.append(
            {"start": ds[0], "until": last, "last_exit": max(closes), "pnl": pnl}
        )
    x = np.array([r["pnl"]["NMR"] for r in paths])
    return {
        "n": len(x),
        "loss": int((x < 0).sum()),
        "min": x.min(),
        "median": np.median(x),
        "max": x.max(),
        "worst": paths[np.argmin(x)]["start"],
        "better": {
            k: int(sum(t["pnl"]["NMR"] > t["pnl"][k] for t in paths))
            for k in LEAVE.values()
        },
        "paths": paths,
    }


def transition(before, after):
    # Includes tickets that were too large to fund at the open but later funded.
    out = {}
    for leg in "NMR":
        a, b = [
            {r["uid"]: r for r in rows["orders"] if r["leg"] == leg}
            for rows in (before, after)
        ]
        assert a.keys() == b.keys()
        changes = defaultdict(list)
        for uid, r in a.items():
            s = b[uid]
            if "pnl" in r or "pnl" in s:
                category = (
                    "both"
                    if "pnl" in r and "pnl" in s
                    else ("lost" if "pnl" in r else "added")
                )
                changes[category].append(
                    [uid, r["status"], s["status"], s.get("pnl", 0) - r.get("pnl", 0)]
                )
        out[leg] = {
            k: {"n": len(v), "diff": sum(j[-1] for j in v), "detail": v}
            for k, v in changes.items()
        }
    return out


def main():
    import json

    data = prior.read(HERE / "books.json.gz")
    results = json.loads((HERE / "results.json").read_text())
    rng = np.random.default_rng(251)
    draws = {}
    comparisons = {}
    changes = {}
    for case, t in data.items():
        n = len({r[0][:7] for r in t["NMR"]["nav"]})
        if n not in draws:
            ix = rng.integers(0, n, size=(9999, (n + 2) // 3))
            draws[n] = ((ix[:, :, None] + np.arange(3)) % n).reshape(9999, -1)[:, :n]
        comparisons[case] = compare(t, results[case], draws[n])
        if case.startswith("hour") and case.endswith("keep"):
            a = case.replace("hour", "new")
            changes[case] = transition(data[a]["NMR"], t["NMR"])
            delta = sum(z["diff"] for v in changes[case].values() for z in v.values())
            assert (
                abs(delta - results[case]["NMR"]["pnl"] + results[a]["NMR"]["pnl"])
                < 1e-5
            )
    arr = tapes()
    restarts = {
        MAIN: restart(arr["all", False], DAYS, 15),
        LATE: restart(arr["hour", True], DAYS[DAYS.index(RECENT) :], 30),
    }
    dump("increments.json", comparisons)
    dump("transitions.json", changes)
    dump("restarts.json", restarts)
    for k, x in restarts.items():
        print(k, {a: b for a, b in x.items() if a != "paths"})
        for leg, t in comparisons[k].items():
            print(leg, round(t["diff"]), round(t["other"]), np.round(t["ci"]))


if __name__ == "__main__":
    main()
