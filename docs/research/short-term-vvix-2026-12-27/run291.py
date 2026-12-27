"""L-291: VVIX divergence. All returns in bp unless otherwise noted."""

import csv
import gzip
import hashlib
import json
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parent
LAB = ROOT.parent
DATA = LAB / "short-term-bond-end-2026-12-25/data"
RAW = LAB.parents[1] / "data-raw/market-radar"
SNAP = ROOT / "vol.csv"
SPY = LAB / "short-term-mix-rebalance-2026-12-26/spy.json"
SYMS = ("SPY", "TLT")
FIRST = "2012-03-14"
LAST = "2026-11-27"


def read(k):
    return json.loads(gzip.decompress((DATA / (k + ".json.gz")).read_bytes()))


def prices():
    days = [d for d in read("calendar")["days"]["XNYS"] if FIRST <= d <= LAST]
    assert days == sorted(set(days)) and len(days) == 3699
    if not SNAP.exists():
        raw = [
            dict(json.loads((RAW / (s + ".json")).read_bytes()))
            for s in ["VIX", "VVIX"]
        ]
        with SNAP.open("w") as f:
            w = csv.writer(f, lineterminator="\n")
            w.writerow(["date", "VIX", "VVIX"])
            for d in days:
                w.writerow([d, *[r.get(d, "") for r in raw]])
    with SNAP.open() as f:
        rows = list(csv.DictReader(f))
    assert [r["date"] for r in rows] == days
    assert [r["date"] for r in rows if not r["VVIX"]] == ["2013-05-13"]
    v = np.array([[float(r["VIX"]), float(r["VVIX"] or "nan")] for r in rows])
    assert np.nanmin(v) > 0
    funds = {}
    for k in SYMS:
        q = read(k)["rows"]
        a, b, h, l, vol, _ = np.array([q[d] for d in days], float).T
        assert ((vol > 0) & (l > 0) & (l <= a) & (a <= h) & (l <= b) & (b <= h)).all()
        cash = (
            json.loads(SPY.read_bytes())["cash"]
            if k == "SPY"
            else read("cash")[k]["div"]
        )
        funds[k] = (a, b, np.array([cash.get(d, 0) for d in days]))
    return days, v, funds


def state(v, funds):
    diff = np.diff(v, axis=0)
    direction = np.where(np.isfinite(diff), np.sign(diff), 0).astype(int)
    changes = [(b[1:] + c[1:]) / b[:-1] - 1 for a, b, c in funds.values()]
    feat = np.column_stack(
        [v[1:, 0] / 5, diff[:, 0] / v[:-1, 0] * 20, *[100 * z for z in changes]]
    )
    return np.vstack(([0, 0], direction)), np.vstack((np.zeros(4), feat))


def select(i, pool, features):
    options = pool[(abs(pool - i) >= 6) & (abs(pool - i) <= 252)]
    ds = features[options] - features[i]
    ordered = options[np.lexsort((options, np.sum(ds**2, axis=1)))]

    def pick(prior):
        taken = []
        for j in ordered:
            if (not prior or j < i) and all(abs(j - k) >= 6 for k in taken):
                taken.append(int(j))
                if len(taken) == 3:
                    break
        return taken

    return pick(False), pick(True)


def perf(price, i, delay=0, cost=5):
    a, b, c = price
    start = i + 1 + delay
    last = start + 4
    return (
        (b[last] * (1 - cost / 1e4) + sum(c[start + 1 : last + 1]))
        / (a[start] * (1 + cost / 1e4))
        - 1
    ) * 1e4


def account(price, events, days):
    a, b, c = price
    nav = peak = 1.0
    dd = 0.0
    used = []
    free = 0
    for z in events:
        i = z["i"]
        if i < free:
            continue
        used.append(i)
        free = i + 5
        shares = nav / (a[i + 1] * 1.0005)
        for j in range(i + 1, free + 1):
            nav = shares * (b[j] * 0.9995 + sum(c[i + 2 : j + 1]))
            peak = max(peak, nav)
            dd = min(dd, nav / peak - 1)
        z["equity"] = nav
    assert (
        abs(nav - np.prod([1 + z["net"] / 1e4 for z in events if "equity" in z])) < 1e-9
    )
    years = (
        (np.datetime64(days[-1]) - np.datetime64(days[0]))
        / np.timedelta64(1, "D")
        / 365.25
    )
    return {"n": len(used), "end": nav, "cagr": nav ** (1 / years) - 1, "drawdown": dd}


def uncertainty(scores, delta, n):
    total = len(scores)
    assert abs(scores.sum()) < 1e-6
    var = scores @ scores + 2 * sum(
        (1 - h / 21) * (scores[h:] @ scores[:-h]) for h in range(1, 21)
    )
    se = float(np.sqrt(var) / n)
    block, extra = divmod(total, 21)
    sums = np.r_[0, np.cumsum(np.r_[scores, scores[:21]])]
    rng = np.random.default_rng(291)
    z = rng.integers(total, size=(19999, block + 1))
    u = z[:, :block]
    w = z[:, -1]
    boot = ((sums[u + 21] - sums[u]).sum(axis=1) + sums[w + extra] - sums[w]) / n
    return {
        "se": se,
        "t": delta / se,
        "p": (1 + int((boot >= delta).sum())) / 20000,
        "ci": list(delta - np.quantile(boot, [0.975, 0.025])),
    }


def holm(ps):
    out = np.zeros(len(ps))
    last = 0
    for j, k in enumerate(np.argsort(ps)):
        last = max(last, min(1, ps[k] * (len(ps) - j)))
        out[k] = last
    return list(out)


def trial(days, price, signals, feat):
    a, b, c = price
    events = []
    for i, peers, old in signals:
        row = {
            "i": i,
            "signal": days[i],
            "buy": days[i + 1],
            "sell": days[i + 5],
            "peers": peers,
            "past": old,
            "gap": ((a[i + 1] + c[i + 1]) / b[i] - 1) * 1e4,
            "gross": perf(price, i, cost=0),
            "net": perf(price, i),
        }
        if len(peers) == 3:
            dist = feat[peers] - feat[i]
            ref = np.mean([perf(price, k, cost=0) for k in peers])
            row.update(
                supported=bool(abs(dist).max() <= 1),
                distance=np.linalg.norm(dist, axis=1).mean(),
                control=ref,
                diff=row["net"] - ref,
                double=perf(price, i, cost=10) - ref,
                delayed=perf(price, i, 1)
                - np.mean([perf(price, k, 1, 0) for k in peers]),
                equal=row["net"] - np.mean([perf(price, k) for k in peers]),
            )
        if len(old) == 3:
            row["prior"] = row["net"] - np.mean([perf(price, k, cost=0) for k in old])
        events.append(row)
    matched = [r for r in events if "diff" in r]
    n = len(matched)

    def avg(rows, k):
        return float(np.mean([r[k] for r in rows])) if rows else None

    def group(rows, k="diff"):
        return {"n": len(rows), "avg": avg(rows, k)}

    delta = avg(matched, "diff")
    net = avg(matched, "net")
    ref = avg(matched, "control")
    scores = np.zeros(len(days))
    counts = np.zeros(len(days))
    for r in matched:
        scores[r["i"]] += r["net"] - net
        for k in r["peers"]:
            scores[k] -= (perf(price, k, cost=0) - ref) / 3
            counts[k] += 1
    out = {k: avg(events, k) for k in ["gross", "net", "gap"]}
    out.update(
        events=len(events),
        matched=n,
        matchedNet=net,
        control=ref,
        median=float(np.median([r["diff"] for r in matched])),
        win=avg([{"v": int(r["net"] > 0)} for r in events], "v"),
        unique=int((counts > 0).sum()),
        maxUses=int(counts.max()),
        drop5=group(sorted(matched, key=lambda r: r["diff"])[:-5]),
        early=group([r for r in matched if r["signal"] < "2020"]),
        late=group([r for r in matched if r["signal"] >= "2020"]),
        supported=group([r for r in matched if r["supported"]]),
        prior=group([r for r in events if "prior" in r], "prior"),
        account=account(price, events, days),
        **{
            k: avg(matched, k)
            for k in ["diff", "double", "delayed", "equal", "distance"]
        },
        **uncertainty(scores, delta, n),
    )
    return events, out


def passes(r):
    return bool(
        r["matched"] >= 100
        and r["prior"]["n"] >= 100
        and r["early"]["n"] >= 30
        and r["late"]["n"] >= 30
        and r["net"] > 0
        and r["diff"] >= 10
        and r["t"] >= 3
        and r["holm"] <= 0.05
        and min(
            r["double"],
            r["delayed"],
            *[r[k]["avg"] for k in ["drop5", "early", "late", "prior"]],
        )
        > 0
        and r["account"]["end"] > 1
    )


def run():
    days, v, funds = prices()
    d, f = state(v, funds)
    all_rows, stats = {}, {}
    for sign in [1, -1]:

        def subset(other, s=sign):
            return np.flatnonzero((d[:-6, 0] == s) & (d[:-6, 1] == other))

        pool = subset(sign)
        signals = [(int(i), *select(i, pool, f)) for i in subset(-sign)]
        for sym in SYMS:
            label = ("up" if sign == 1 else "down") + sym
            all_rows[label], stats[label] = trial(days, funds[sym], signals, f)
    for r, p in zip(
        stats.values(), holm([r["p"] for r in stats.values()]), strict=True
    ):
        r["holm"] = p
        r["watch"] = passes(r)
    files = [
        ROOT / "PLAN.md",
        SNAP,
        SPY,
        *[DATA / (s + ".json.gz") for s in ("calendar", "cash", *SYMS)],
    ]
    hashes = {
        str(p.relative_to(LAB)): hashlib.sha256(p.read_bytes()).hexdigest()
        for p in files
    }
    (ROOT / "results.json").write_text(
        json.dumps({"hashes": hashes, "rules": stats}, allow_nan=False, indent=2) + "\n"
    )
    raw = json.dumps(
        {"days": days, "events": all_rows}, allow_nan=False, separators=(",", ":")
    ).encode()
    (ROOT / "trades.json.gz").write_bytes(gzip.compress(raw, mtime=0))


if __name__ == "__main__":
    run()
