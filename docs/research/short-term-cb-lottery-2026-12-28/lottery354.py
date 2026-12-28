"""Uniform contiguous subscription blocks, not independent lottery tickets."""

import sys
from datetime import date

import numpy as np
import pandas as pd
from fetch354 import HERE, SALE, read, write

sys.path.insert(0, str(SALE))
import sale314 as sale

UNIT = 1000
N = 100000
START = "2022-08-01"
END = "2026-11-30"


def enumerate_wins(r):
    n = r["last"] - r["first"] + 1
    offsets = np.concatenate(
        [
            np.arange(
                (int(s) - r["first"]) % 10 ** len(s), n, 10 ** len(s), dtype=np.int64
            )
            for s in r["suffix"]
        ]
    )
    offsets.sort()
    assert len(offsets) == r["wins"] and (np.diff(offsets) > 0).all()
    return n, offsets


def counts(n, hits, width=UNIT, step=1):
    """A_j counts starts with multiplicity max(wins-j+1,0). Second differences recover exact masses."""
    assert 0 < width <= n and step >= 1
    total = (n - width) // step + 1
    left = np.maximum(0, (hits - width + step) // step)
    right = np.minimum(total - 1, hits // step)
    a = []
    for j in range(len(hits)):
        weight = int(np.maximum(0, right[: len(hits) - j] - left[j:] + 1).sum())
        if weight == 0:
            break
        a.append(weight)
    a.extend([0, 0])
    out = [total - a[0] + a[1]] + [u - 2 * v + w for u, v, w in zip(a, a[1:], a[2:])]
    assert sum(out) == total and min(out) >= 0
    return out


def make():
    data = sale.load("checks")
    issues = data["issues"]
    ds, books, _ = sale.prep(issues)
    draws = read(HERE / "draws.json.gz")
    assert set(issues) == set(draws)
    dist = {}
    rows = []
    for k, z in sorted(issues.items(), key=lambda a: (a[1]["sub"], a[0])):
        r = draws[k]
        if "excluded" in r:
            assert z["sub"] < START and k == "127067"
            continue
        n, hits = enumerate_wins(r)
        assert abs(100 * len(hits) / n - z["rate"]) <= 5.001e-9
        a = counts(n, hits)
        b = counts(n, hits, step=UNIT)
        dist[k] = {"starts": a, "aligned": b}
        if not START <= z["sub"] <= END:
            continue
        assert z["unit"] == 1000 and z["price"] == 100
        listing = z["day"]
        pay = ds[ds.index(z["sub"]) + 2]
        days = (date.fromisoformat(listing) - date.fromisoformat(pay)).days
        assert days > 0
        o, _, v = books[k][listing]
        sold = v > 0 and o > 70000
        proceeds = o / 100 if sold else 0
        rate = UNIT * len(hits) / n
        cost = 1000 * 0.02 * days / 365
        gross = proceeds * 0.9985 - 1000
        gain = gross - cost
        bars = data["checks"][k].get("60", [None, []])[1]
        low = next(
            (
                float(t[3])
                for t in bars
                if t[0] == listing + " 10:30" and float(t[5]) > 0
            ),
            None,
        )

        def avg(c):
            return sum(i * w for i, w in enumerate(c)) / sum(c)

        rows.append(
            {
                "code": k,
                "name": z["name"],
                "market": "SH" if k.startswith("11") else "SZ",
                "sub": z["sub"],
                "pay": pay,
                "listing": listing,
                "days": days,
                "open": o / 1000,
                "sold": sold,
                "units": n,
                "wins": len(hits),
                "rate": rate,
                "zero": a[0] / sum(a),
                "multi": sum(a[2:]) / sum(a),
                "mu": avg(a),
                "alignedZero": b[0] / sum(b),
                "alignedMu": avg(b),
                "gain": gain,
                "cash": gross,
                "expected": gain * rate,
                "extraFee": (gain - 0.005 * proceeds) * rate,
                "capital": (gain - cost) * rate,
                "low": low,
                "stress": (10 * low * 0.9985 - 1000 - cost) * rate if low else None,
                "draw": r["draw"],
                "path": r["path"],
            }
        )
    write(HERE / "blocks.json.gz", dist)
    z = pd.DataFrame(rows)
    z.to_csv(HERE / "issues.csv", index=False)
    return z, dist


def stats(z):
    periods = pd.period_range(START, END, freq="M")
    m = (
        z.groupby(z["sub"].str[:7])
        .expected.agg(["sum", "size"])
        .reindex(periods.astype(str), fill_value=0)
    )
    x, n = m["sum"].to_numpy(), m["size"].to_numpy()
    mu = x.sum() / n.sum()
    s = x - mu * n
    var = s @ s + 2 * sum((1 - i / 3) * (s[i:] @ s[:-i]) for i in [1, 2])
    j = np.random.default_rng(354).integers(len(n), size=(49999, (len(n) + 2) // 3))
    ix = (j[:, :, None] + np.arange(3)).reshape(len(j), -1)[:, : len(n)] % len(n)
    den = n[ix].sum(axis=1)
    assert min(den) > 0
    boots = s[ix].sum(axis=1) / den
    return {
        "months": int((n > 0).sum()),
        "t": x.sum() / np.sqrt(var),
        "p": (1 + int((boots >= mu).sum())) / 50000,
        "ci": (mu - np.quantile(boots, [0.975, 0.025])).tolist(),
    }


def metrics(a, peak, lots):
    def qs(v):
        return np.quantile(v, [0.05, 0.5, 0.95, 0.99]).tolist()

    return {
        "avg": a.mean(),
        "quantiles": qs(a),
        "zero": float((lots == 0).mean()),
        "negative": float((a < 0).mean()),
        "peak": qs(peak),
        "above": float((peak > 5000).mean()),
        "lots": qs(lots),
        "max": int(peak.max()),
        "se": a.std() / np.sqrt(len(a)),
    }


def simulate(z, h):
    a = np.zeros(N)
    cash = np.zeros(N)
    peak = np.zeros(N)
    total = np.zeros(N)
    dates = sorted(
        [(r.pay, 0, r.Index) for r in z.itertuples()]
        + [(r.listing, 1, r.Index) for r in z.itertuples()]
    )
    for _, side, i in dates:
        q = h[i].astype(float)
        if not side:
            total += q
            cash += 1000 * q
            peak = np.maximum(peak, cash)
            a += q * z.at[i, "gain"]
        else:
            cash -= 1000 * q
    assert not cash.any()
    out = metrics(a, peak, total)
    out.update(
        theory=float((z.mu * z.gain).sum()),
        noHit=z.zero.prod(),
        n=len(z),
        net=z.expected.sum(),
        mean=z.expected.mean(),
        hands=z.rate.sum(),
        losses=int((z.gain < 0).sum()),
        alignedNoHit=z.alignedZero.prod(),
        alignedNet=(z.alignedMu * z.gain).sum(),
    )
    return out


def main():
    z, dist = make()
    rng = np.random.default_rng(354)
    h = []
    for k in z.code:
        counts = dist[k]["starts"]
        h.append(
            np.searchsorted(
                np.cumsum(counts), rng.integers(sum(counts), size=N), side="right"
            ).astype(np.uint8)
        )
    years = z["sub"].str[:4]
    sims = {k: simulate(g, h) for k, g in [("all", z), *z.groupby(years)]}
    s = sims["all"]
    priced = z[z.low.notna()]
    stress = {
        "early": z[years < "2024"].expected.mean(),
        "late": z[years >= "2024"].expected.mean(),
        "sh": z[z.market == "SH"].expected.mean(),
        "sz": z[z.market == "SZ"].expected.mean(),
        "trim": z.expected.sort_values().iloc[:-10].mean(),
        "fee": z.extraFee.mean(),
        "carry": z.capital.mean(),
        "hour": priced.stress.mean(),
        "time": z.expected.mean() - 1,
        **{"omit" + y: z[years != y].expected.mean() for y in sorted(set(years))},
    }
    span = (date.fromisoformat(z.listing.max()) - date.fromisoformat(START)).days
    test = stats(z)
    out = {
        "simulation": sims,
        "stats": test,
        "stress": stress,
        "top": z.expected.nlargest(10).sum(),
        "nHour": len(priced),
        "hourWeight": priced.rate.sum() / s["hands"],
        "hourBase": priced.expected.mean(),
        "reserve": (z.cash * z.rate).sum() - 5000 * 0.02 * span / 365,
        "reserveDays": span,
        "medianDays": z.days.median(),
        "capitalCost": ((z.cash - z.gain) * z.rate).sum(),
        "weightedLoss": z[z.gain < 0].rate.sum() / s["hands"],
        "weightedDays": (z.days * z.rate).sum() / s["hands"],
    }
    out["watch"] = bool(
        len(z) >= 200
        and test["months"] >= 36
        and z.sold.all()
        and s["mean"] >= 1
        and test["t"] >= 3
        and test["p"] <= 0.05
        and all(v > 0 for v in stress.values())
        and len(priced) >= 0.6 * len(z)
        and out["hourWeight"] >= 0.6
        and s["quantiles"][0] > 0
    )
    write(HERE / "results.json", out)
    print(s, test, stress, out["watch"])


if __name__ == "__main__":
    main()
