"""L-355. Exposure by public issue size; zero return on every skipped opportunity."""

import json
import sys
from datetime import date
from pathlib import Path

import numpy as np
import pandas as pd

HERE = Path(__file__).resolve().parent
BASE = HERE.parent / "short-term-cb-lottery-2026-12-28"
sys.path.insert(0, str(BASE))
from audit354 import sweep
from lottery354 import END, START, counts, enumerate_wins, read

WIDTHS = (100, 500, 1000)
N = 100000
LIMIT = 10**9


def sample():
    z = pd.read_csv(BASE / "issues.csv", dtype={"code": str})
    a = pd.read_csv(HERE / "amounts.csv", dtype={"code": str})
    assert len(a) == len(z) == 359 and set(a.code) == set(z.code)
    z = (
        z.merge(a, validate="one_to_one")
        .sort_values(["sub", "code"])
        .reset_index(drop=True)
    )
    assert (z.date < z["sub"]).all() and z.sold.all()
    z["large"] = z.face >= LIMIT
    return z


def blocks(z):
    draws = read(BASE / "draws.json.gz")
    out = {w: [] for w in WIDTHS}
    for r in z.itertuples():
        n, hits = enumerate_wins(draws[r.code])
        assert n == r.units and len(hits) == r.wins
        for w in WIDTHS:
            a = counts(n, hits, w)
            assert a == sweep(n, hits, w, 1) and sum(a) == n - w + 1
            out[w].append(a)
    return out


def stats(z, values):
    periods = pd.period_range(START, END, freq="M").astype(str)
    m = (
        values.groupby(z["sub"].str[:7])
        .agg(["sum", "size"])
        .reindex(periods, fill_value=0)
    )
    x, n = m["sum"].to_numpy(), m["size"].to_numpy()
    mu = x.sum() / n.sum()
    s = x - mu * n
    var = s @ s + 2 * sum((1 - i / 3) * (s[i:] @ s[:-i]) for i in [1, 2])
    j = np.random.default_rng(355).integers(len(n), size=(49999, (len(n) + 2) // 3))
    ix = (j[:, :, None] + np.arange(3)).reshape(len(j), -1)[:, : len(n)] % len(n)
    den = n[ix].sum(axis=1)
    assert min(den) > 0
    boots = s[ix].sum(axis=1) / den
    return {
        "net": x.sum(),
        "mean": mu,
        "t": x.sum() / np.sqrt(var),
        "p": (1 + int((boots >= mu).sum())) / 50000,
        "ci": (mu - np.quantile(boots, [0.975, 0.025])).tolist(),
    }


def replay(z, h, span):
    # End-of-day balances accrue interest. A same-day repayment cannot fund a new payment here.
    schedule = sorted(
        [(r.pay, 0, r.Index) for r in z.itertuples()]
        + [(r.listing, 1, r.Index) for r in z.itertuples()]
    )
    last = date.fromisoformat(START)
    live = np.zeros(h.shape[1], dtype=np.int16)
    peak = live.copy()
    extra = np.zeros(h.shape[1])
    net = np.full(h.shape[1], -float(len(z)))
    reserve = net - 2000 * 0.02 * span / 365
    for d, sell, i in schedule:
        today = date.fromisoformat(d)
        days = (today - last).days
        if days:
            extra += np.maximum(live - 2, 0) * 40.0 * days / 365
            last = today
        if sell:
            live -= h[i]
            net += h[i] * z.at[i, "gain"]
            reserve += h[i] * z.at[i, "cash"]
        else:
            live += h[i]
            peak = np.maximum(peak, live)
    assert not live.any()
    return net, peak, reserve - extra, extra


def describe(g, h, span):
    net, peak, res, extra = replay(g, h, span)
    assert abs(net.mean() - g.profit.sum()) < 6 * net.std() / np.sqrt(len(net))
    return dict(
        n=len(g),
        months=int(g["sub"].str[:7].nunique()),
        hands=g.mu.sum(),
        noHit=g.zeroProb.prod(),
        net=g.profit.sum(),
        before=g.value.sum(),
        breakEven=g.value.mean(),
        every=g.profit.mean(),
        sim=net.mean(),
        q=np.quantile(net, [0.05, 0.5, 0.95]).tolist(),
        loss=(net < 0).mean(),
        above=[(peak > i).mean() for i in (1, 2, 3)],
        reserveNet=res.mean(),
        reserveLoss=(res < 0).mean(),
        extra=extra.mean(),
    )


def calculate(z, masses, w):
    g = z.copy()
    g["mu"] = [sum(i * v for i, v in enumerate(a)) / sum(a) for a in masses]
    g["zeroProb"] = [a[0] / sum(a) for a in masses]
    g["value"] = g.mu * g.gain
    g["profit"] = g.value - 1
    rng = np.random.default_rng(355)
    h = np.array(
        [
            np.searchsorted(np.cumsum(a), rng.integers(sum(a), size=N), side="right")
            for a in masses
        ],
        dtype=np.uint8,
    )
    span = (date.fromisoformat(g.listing.max()) - date.fromisoformat(START)).days
    large = g[g.large]
    r = {k: describe(v, h, span) for k, v in [("A", g), ("B", large)]}
    r["delta"] = r["B"]["net"] - r["A"]["net"]
    r["reserveDays"] = span
    if w == 100:
        v = g.profit.where(g.large, 0)
        r["cash"] = stats(g, v)
        r["all"] = stats(g, v - g.profit)
        r["joint"] = max(r["cash"]["p"], r["all"]["p"])
        s = large.profit
        early = large["sub"] < "2024"
        sh = large.market == "SH"
        stress = dict(
            early=s[early].sum(),
            late=s[~early].sum(),
            sh=s[sh].sum(),
            sz=s[~sh].sum(),
            trim=s.sum() - s.nlargest(5).sum(),
            fee=(s - 0.005 * large.open * 10 * large.mu).sum(),
            time=s.sum() - len(s),
        )
        r["stress"] = stress
        r["watch"] = bool(
            len(large) >= 80
            and r["B"]["months"] >= 30
            and r["joint"] <= 0.05
            and all(r[k]["mean"] > 0 and r[k]["t"] >= 3 for k in ("all", "cash"))
            and min(stress.values()) > 0
            and r["B"]["q"][0] > 0
        )
    return r, g


def main():
    z = sample()
    masses = blocks(z)
    out = {}
    rows = z[
        [
            "code",
            "name",
            "market",
            "sub",
            "date",
            "offer",
            "face",
            "large",
            "pay",
            "listing",
            "open",
            "gain",
        ]
    ].copy()
    for w in WIDTHS:
        r, g = calculate(z, masses[w], w)
        out[str(w)] = r
        for k in ["mu", "zeroProb", "profit"]:
            rows[k + str(w)] = g[k]
    rows.to_csv(HERE / "issues.csv", index=False)
    for file, obj in [("results", out), ("blocks", masses)]:
        (HERE / (file + ".json")).write_text(
            json.dumps(obj, ensure_ascii=False, allow_nan=False, indent=2) + "\n"
        )
    print(out["100"])


if __name__ == "__main__":
    main()
