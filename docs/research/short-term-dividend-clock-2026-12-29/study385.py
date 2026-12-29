"""Paired incremental exit value for a single dividend-bearing lot. All returns in bp."""

import json
import sys
from hashlib import sha256
from pathlib import Path

import numpy as np
import pandas as pd

HERE = Path(__file__).resolve().parent
CASH = HERE.parent / "short-term-ex-cash-2026-12-27"
sys.path.insert(0, str(CASH))
from cash294 import BASE, OLD, Market, candidates, read_raw

TESTS = ["A", "H"]
MONTHS = pd.period_range("2016-01", "2023-07", freq="M")
FIELDS = ["price", "tax", "cost", "exception", "carry", "net", "flat", "stress"]


def digest():
    files = [
        HERE / "PLAN.md",
        HERE / "study385.py",
        CASH / "cash294.py",
        CASH / "events.csv.gz",
        BASE / "scan.py",
        OLD / "engine.py",
        HERE.parents[2] / "research-py/factorlab/backtest.py",
    ]
    return sha256(b"".join(f.read_bytes() for f in files)).hexdigest()


def calendar(days):
    first = days[(days.day <= 28) & (days >= "2015-12-01") & (days < "2023-07-01")]
    b = days.get_indexer(first)
    t = days.get_indexer(first + pd.DateOffset(months=1))
    return dict(zip(b[t > 0], t[t > 0]))


def choose(m, cl, ref):
    z, excluded, flow = candidates(m, cl, ref)
    events = np.zeros(cl.shape, bool)
    for d, stocks in excluded.items():
        if d >= 0:
            events[d, stocks] = True
    valid = np.isfinite(cl) & (cl > 0)
    plain = np.abs(ref - np.roll(cl, 1, axis=0)) <= 0.01000001
    dates = calendar(m.days)
    assert max(t - b for b, t in dates.items()) <= 25
    rows = []
    for e in z.itertuples():
        j, x = e.j, e.t
        for b in range(x - 25, x):
            t = dates.get(b, -1)
            if t <= x or not m.pool[b - 1, j] or not m.buy[b, j]:
                continue
            if not valid[b:t, j].all() or events[b + 1 : t, j].sum() != 1:
                continue
            if not plain[b + 1 : x, j].all() or not plain[x + 1 : t, j].all():
                continue
            rows.append(
                (e.code, j, b, x, t, e.high, e.cash10 / 10, cl[x - 1, j], cl[t - 1, j])
            )
    a = pd.DataFrame(
        rows,
        columns=["code", "j", "b", "x", "t", "high", "cash", "recordClose", "close"],
    ).sort_values(["t", "code"])
    assert not a.duplicated(["t", "code"]).any()
    return a, events, flow


def proceeds(px, rate, slip):
    v = px * 1000
    return v * (1 - rate + 0.00025 - slip) - np.maximum(5, v * 0.00025)


def pair(p, q, net1, net2, div, close, days, changed, bad):
    # All amounts on a 1000-share lot. Common dividend and sunk costs cancel.
    factor = 10 / close
    saved = np.where(changed & ~bad, div * 100, 0)
    early = net1 - div * 200
    funding = early * 0.02 * days / 365
    diff = np.where(bad, -early, net2 - net1 + saved) - funding
    price = np.where(bad, 0, (q - p) * 1000)
    return {
        k: factor * v
        for k, v in zip(
            FIELDS,
            [
                price,
                saved,
                np.where(bad, 0, diff + funding - price - saved),
                np.where(bad, -early, 0),
                -funding,
                diff,
                diff - saved,
                diff - funding - np.where(changed, q, 0),
            ],
        )
    }


def fill(m, a, op, cl, ref, events):
    j, t = a.j.to_numpy(), a.t.to_numpy()
    due = t + 10
    assert m.days[max(due)] <= pd.Timestamp("2023-08-15")
    first = m.next_sell[t, j]
    late = m.next_sell[t + 1, j]
    changed = first == t
    i = np.minimum(first, due)
    h = np.minimum(late, due)
    bad = changed & (late > due)
    for n in range(1, 11):
        d = t + n
        broken = events[d, j] | ~(np.abs(ref[d, j] - cl[d - 1, j]) <= 0.01000001)
        bad |= changed & (h >= d) & broken
    same = ~changed

    def quote(d):
        px = np.where(first > due, 0.0, op[d, j])
        px = np.where(bad & (d > t), 0.0, px)
        return px, proceeds(px, m.rs[d], m.slip[d, j])

    p, net1 = quote(i)
    q, net2 = quote(h)
    elapsed = (m.days[h] - m.days[i]).days.to_numpy()
    assert np.all((i == h) == same)
    assert np.isfinite(net1[changed]).all() and np.isfinite(net2[changed & ~bad]).all()
    for name, index in [
        ("buy", a.b),
        ("ex", a.x),
        ("date", t),
        ("early", i),
        ("late", h),
    ]:
        a[name] = m.days[index].strftime("%Y-%m-%d")
    a.loc[first > due, "early"] = ""
    a.loc[late > due, "late"] = ""
    a["blocked"], a["stuck"], a["bad"] = same, first > due, bad
    a["p"], a["q"], a["elapsed"] = p, q, elapsed
    for k, v in pair(
        p, q, net1, net2, a.cash.to_numpy(), a.close.to_numpy(), elapsed, changed, bad
    ).items():
        a[k] = np.where(same, 0, v)
    assert np.isfinite(a[FIELDS]).all().all()
    return a.drop(columns=["j", "b", "x", "t"])


def daily(a):
    return a.groupby("date")[FIELDS].mean()


def describe(a):
    d = daily(a)
    return dict(
        n=len(a),
        days=len(d),
        events=len(a.drop_duplicates(["code", "ex"])),
        blocked=int(a.blocked.sum()),
        bad=int(a.bad.sum()),
        stuck=int(a.stuck.sum()),
        win=float((a.net > 0).mean()),
        winDay=float((d.net > 0).mean()),
        median=a.net.median(),
        p05=a.net.quantile(0.05),
        p95=a.net.quantile(0.95),
        **d.mean().to_dict(),
    )


def inference(y, ix):
    g = (
        y.groupby(pd.PeriodIndex(y.index, freq="M"))
        .agg(["sum", "size"])
        .reindex(MONTHS, fill_value=0)
    )
    x, n = g["sum"].to_numpy(), g["size"].to_numpy()
    mu = x.sum() / n.sum()
    s = x - mu * n
    var = s @ s + 2 * sum((1 - i / 3) * (s[i:] @ s[:-i]) for i in (1, 2))
    den = n[ix].sum(axis=1)
    assert den.min() > 0 and var > 0
    centered = s[ix].sum(axis=1) / den
    return {
        "t": x.sum() / np.sqrt(var),
        "p": (1 + int((centered >= mu).sum())) / (1 + len(ix)),
        "ci": (mu - np.quantile(centered, [0.975, 0.025])).tolist(),
    }


def summarize(a, ix):
    r = describe(a)
    d = daily(a)
    years = d.index.str[:4]
    best = d.net.groupby(years).mean().idxmax()
    sh = a.code.str.startswith("6")
    r.update(inference(d.net, ix))
    r["best"] = best
    r["checks"] = {
        "pre": d.net[years < "2020"].mean(),
        "post": d.net[years >= "2020"].mean(),
        "sh": daily(a[sh]).net.mean(),
        "sz": daily(a[~sh]).net.mean(),
        "drop10": d.net.sort_values().iloc[:-10].mean(),
        "dropYear": d.net[years != best].mean(),
        "once": daily(a.drop_duplicates(["code", "ex"])).net.mean(),
        "stress": r["stress"],
    }
    r["annual"] = {k: describe(g) for k, g in a.groupby(a.date.str[:4])}
    return r


def adjust(tests):
    prev = 0
    for i, r in enumerate(sorted(tests.values(), key=lambda r: r["p"])):
        prev = min(1, max(prev, (len(tests) - i) * r["p"]))
        r["holm"] = prev
        r["watch"] = bool(
            r["days"] >= 100
            and r["events"] >= 50
            and r["net"] >= 10
            and r["t"] >= 3
            and prev <= 0.05
            and min(r["checks"].values()) > 0
        )


def run():
    m = Market()
    op, cl, ref = read_raw(m)
    a, ev, flow = choose(m, cl, ref)
    print(flow, len(a), flush=True)
    a = fill(m, a, op, cl, ref, ev)
    a.to_csv(
        HERE / "lots.csv.gz", index=False, compression={"method": "gzip", "mtime": 0}
    )
    n = len(MONTHS)
    starts = np.random.default_rng(385).integers(n, size=(49999, (n + 2) // 3, 1))
    ix = ((starts + np.arange(3)) % n).reshape(len(starts), -1)[:, :n]
    tests = {"A": summarize(a, ix), "H": summarize(a[a.high], ix)}
    adjust(tests)
    data = {"hash": digest(), "source": flow, "tests": tests}
    (HERE / "results.json").write_text(
        json.dumps(data, indent=2, allow_nan=False) + "\n"
    )
    for k, r in tests.items():
        print(k, {x: v for x, v in r.items() if x != "annual"})


if __name__ == "__main__":
    run()
