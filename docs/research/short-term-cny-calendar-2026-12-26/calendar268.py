"""L-268. Gregorian controls on existing six-session signals. All differences in 100 log units."""

import csv
import gzip
import hashlib
import json
from bisect import bisect_left
from datetime import date
from math import log
from pathlib import Path
from statistics import mean

import numpy as np
import pandas as pd
from scipy.linalg import orth
from scipy.stats import t as student

HERE = Path(__file__).resolve().parent
LAB = HERE.parent
ORIGINAL = LAB / "calendar-cn-2026-11-30"
IDX = LAB / "etf-volume-2026-11-25/inputs.json"
ETF = LAB / "etf-adjust-audit-2026-11-30/inputs-raw.json.gz"
FUT = LAB / "short-term-futures-basis-2026-12-26/contracts.csv.gz"
CROSS = LAB / "short-term-cny-cross-2026-12-25/results.json"
SPREAD = LAB / "short-term-cny-spread-2026-12-26/results.json"
SOURCE = [
    IDX,
    ETF,
    FUT,
    CROSS,
    SPREAD,
    ORIGINAL / "results.json",
    ORIGINAL / "inputs.json",
]
FIRST = {"mid": 2005, "small": 2005, "close": 2014, "open": 2014, "future": 2016}
B = 49999


def ldiff(a, b):
    return 100 * log(a / b)


def load():
    assert (
        hashlib.sha256(IDX.read_bytes()).hexdigest()
        == "3f1836349d6a1566e58c85f9d5c987514db71c9ea2f83d7b909bbbf83294e8e5"
    )
    raw = json.loads(IDX.read_bytes())["targets"]
    idx = {
        k: {
            d: p
            for d, p, *_ in raw[c]["rows"]
            if d >= "2004-12-31" and d[5:] != "01-01" and d != "2018-06-18"
        }
        for k, c in [("large", "H00300"), ("mid", "H00905"), ("small", "H00852")]
    }
    cal = sorted(idx["large"])
    assert all(sorted(s) == cal for s in idx.values())
    holidays = {
        int(d[:4]): d
        for d in json.loads((ORIGINAL / "inputs.json").read_bytes())["cny"]["dates"]
        if d >= "2005"
    }
    old = json.loads((ORIGINAL / "results.json").read_bytes())["cny_windows"]
    with gzip.open(ETF, "rt") as f:
        em = json.load(f)
    etf = {}
    for c in ["510500", "510300"]:
        info = em["fhsp"][c]
        assert not any(
            "2014" <= s["date"] and s["date"][5:7] <= "03" for s in info["splits"]
        )
        div = {s["ex"]: s["per10"] / 10 for s in info["dividends"]}
        etf[c] = {
            d: (o, close, div.get(d, 0)) for d, o, close, *_ in em["kline"][c + "_fqt0"]
        }
    contracts = {}
    with gzip.open(FUT, "rt") as f:
        for r in csv.DictReader(f):
            if r["code"][-2:] == "03":
                contracts[r["code"], r["day"]] = (
                    float(r["open"]),
                    float(r["close"]),
                    int(r["volume"]),
                )
    return idx, cal, holidays, old, etf, contracts


def change(pair, d, e, which):
    return (pair[e][which] + pair[e][2]) / pair[d][which]


def future(contracts, yr, d, k):
    ic = contracts["IC" + str(yr)[-2:] + "03", d.replace("-", "")]
    f = contracts["IF" + str(yr)[-2:] + "03", d.replace("-", "")]
    assert min(ic[2], f[2]) > 0
    return ic[k], f[k]


def build():
    idx, cal, holidays, old, etf, contracts = load()
    rows = []
    for j, d in enumerate(cal):
        if d[5:7] > "02":
            continue
        yr = int(d[:4])
        prev, nxt = cal[j - 1], cal[j + 1]
        anchor = holidays[yr]
        k = bisect_left(cal, anchor)
        assert [cal[k - 3], cal[k + 2]] == old[anchor]
        phase = j - k + 3 if k - 3 <= j < k + 3 else -1
        for key, first in FIRST.items():
            if yr < first:
                continue
            jump = None
            if key in ["mid", "small"]:
                val = ldiff(
                    idx[key][d] / idx[key][prev], idx["large"][d] / idx["large"][prev]
                )
            elif key == "future":
                a, b = future(contracts, yr, d, 0)
                c, e = future(contracts, yr, nxt, 0)
                val = ldiff(c / a, e / b)
                if phase == 2:
                    u, v = future(contracts, yr, d, 1)
                    jump = ldiff(c / u, e / v)
            else:
                z = 0 if key == "open" else 1
                u, v = (d, nxt) if z == 0 else (prev, d)
                val = ldiff(*(change(etf[s], u, v, z) for s in ["510500", "510300"]))
                if phase == 2 and key == "open":
                    jump = ldiff(
                        *(
                            (etf[s][nxt][0] + etf[s][nxt][2]) / etf[s][d][1]
                            for s in ["510500", "510300"]
                        )
                    )
            rows.append(
                [
                    key,
                    d,
                    yr,
                    d[5:],
                    d[5:7],
                    date.fromisoformat(d).weekday(),
                    phase,
                    val,
                    jump,
                ]
            )
    df = pd.DataFrame(
        rows,
        columns=["key", "day", "year", "mmdd", "month", "dow", "phase", "y", "jump"],
    )
    return df, holidays


def designs(df, monthly):
    # Use an orthonormal basis since month and leap-day overlaps make indicator columns dependent.
    yr = df.day.str[:7] if monthly else df.day.str[:4]
    z = np.column_stack([pd.get_dummies(s, dtype=float) for s in [yr, df.mmdd, df.dow]])
    Q = orth(z)
    ph = df.phase.to_numpy()
    split = np.column_stack([(ph >= 0) & (ph < 3), ph >= 3]).astype(float)
    return Q, split


def model(df, monthly=False, split=False, full=True, base=None):
    Q, X = base if base is not None else designs(df, monthly)
    if not split:
        X = X.sum(1, keepdims=True)
    y = df.y.to_numpy()
    yy = y - Q @ (Q.T @ y)
    xx = X - Q @ (Q.T @ X)
    weights = np.linalg.solve(xx.T @ xx, xx.T)
    beta = weights @ yy
    if not full:
        return 6 * float(beta[0])
    u = yy - xx @ beta
    n, k = len(y), Q.shape[1] + X.shape[1]
    clusters = pd.get_dummies(df.year, dtype=float).to_numpy()
    g = clusters.shape[1]
    cr1 = g / (g - 1) * (n - 1) / (n - k)
    scores = (weights * u) @ clusters
    cov = cr1 * scores @ scores.T
    out = {}
    contrasts = (
        {"before": [3.0, 0.0], "after": [0.0, 3.0], "combined": [3.0, 3.0]}
        if split
        else {"combined": [6.0]}
    )
    signs = np.random.default_rng(268).choice([-1.0, 1.0], size=(B, g))
    for label, coeff in contrasts.items():
        a = np.array(coeff)
        value = float(a @ beta)
        se = float(np.sqrt(a @ cov @ a))
        delta = student.ppf(0.975, g - 1) * se
        # Restricted model has no holiday coefficients. For the split model the joint null applies.
        mock = signs @ (((a @ weights) * yy) @ clusters)
        out[label] = {
            "value": value,
            "se": se,
            "ci": [value - delta, value + delta],
            "tail": (1 + int((mock >= value - 1e-12).sum())) / (B + 1),
        }
    out.update(n=n, years=g, rank=k)
    return out


def summary(g):
    plain = g[g.phase < 0]
    daily = plain.groupby("mmdd").y.agg(["mean", "count"])
    out = []
    for yr, sub in g.groupby("year"):
        event = sub[sub.phase >= 0].sort_values("phase")
        assert event.phase.tolist() == list(range(6))
        ordinary = sub[sub.phase < 0].groupby("month").y.mean()
        same = daily.reindex(event.mmdd)
        counts = same["count"].fillna(0)
        actual = event.y.to_numpy()
        total = actual.sum()
        drop = 2 if g.key.iloc[0] in ("open", "future") else 3
        resid = actual - same["mean"].to_numpy()
        mo = [float(ordinary[m]) for m in event.month]
        out.append(
            {
                "year": int(yr),
                "first": event.day.iloc[0],
                "last": event.day.iloc[-1],
                "jan": float(ordinary["01"]),
                "feb": float(ordinary["02"]),
                "janN": int((event.month == "01").sum()),
                "event": total,
                "monthBase": sum(mo),
                "overMonth": total - sum(mo),
                "coverage": counts.astype(int).tolist(),
                "sameBase": float(same["mean"].sum()) if counts.min() > 0 else None,
                "sameDiff": float(sum(resid)) if counts.min() > 0 else None,
                "noGapDay": float(np.delete(resid, drop).sum())
                if min(np.delete(counts.to_numpy(), drop)) > 0
                else None,
                "pre": sum(actual[:3]),
                "post": sum(actual[3:]),
                "jump": event.jump.sum(min_count=1)
                if event.jump.notna().any()
                else None,
            }
        )
    return out


def stats(records, holidays):
    groups = {
        "all": records,
        "jan": [r for r in records if holidays[r["year"]][5:7] == "01"],
        "feb": [r for r in records if holidays[r["year"]][5:7] == "02"],
        "early": [r for r in records if r["year"] < 2016],
        "recent": [r for r in records if r["year"] >= 2016],
        "trim": sorted(records, key=lambda x: -x["event"])[2:],
    }
    out = {}
    for k, rows in groups.items():
        if not rows:
            continue
        agg = {"n": len(rows)}
        for name in [
            "event",
            "jan",
            "feb",
            "pre",
            "post",
            "jump",
            "monthBase",
            "overMonth",
            "sameBase",
            "sameDiff",
            "noGapDay",
        ]:
            vals = [r[name] for r in rows if r[name] is not None]
            if vals:
                agg[name] = float(mean(vals))
                if name in ["sameDiff", "overMonth"]:
                    agg[name + "Wins"] = sum(int(v > 0) for v in vals)
        agg["paired"] = sum(r["sameDiff"] is not None for r in rows)
        out[k] = agg
    return out


def permute(g, holidays):
    years = sorted(holidays)
    n = len(years)
    matrix = np.empty((n, n))
    overlap = np.zeros((n, n), int)
    for i, y in enumerate(years):
        a = g[g.year == y]
        days = a.mmdd.tolist()
        v = a.y.to_numpy()
        for j, d in enumerate(years):
            k = bisect_left(days, holidays[d][5:])
            assert k >= 3 and k + 3 <= len(days)
            matrix[i, j] = v[k - 3 : k + 3].sum()
            overlap[i, j] = int((a.phase.to_numpy()[k - 3 : k + 3] >= 0).sum())
    assert np.all(overlap.diagonal() == 6)
    rand = np.random.default_rng(268)
    order = rand.permuted(np.tile(np.arange(n), (B, 1)), axis=1)
    values = matrix[np.arange(n), order].mean(1)
    threshold = float(matrix.diagonal().mean())
    return {
        "mean": values.mean(),
        "actual": threshold,
        "overlap": overlap[np.arange(n), order].mean(),
        "ci": np.quantile(values, [0.025, 0.975]).tolist(),
        "reached": int((values >= threshold - 1e-12).sum()),
        "tail": (1 + int((values >= threshold - 1e-12).sum())) / (B + 1),
        "matrix": matrix.tolist(),
        "overlapMatrix": overlap.tolist(),
    }


def main():
    data, holidays = build()
    res = {
        "files": {
            str(p.relative_to(LAB)): hashlib.sha256(p.read_bytes()).hexdigest()
            for p in SOURCE
        },
        "anchors": list(holidays.values()),
        "cases": {},
    }
    for key, g in data.groupby("key"):
        annual = summary(g)
        q = designs(g, False)
        result = {
            "annual": annual,
            "groups": stats(annual, holidays),
            "year": model(g, base=q),
            "monthly": model(g, True),
            "split": model(g, split=True, base=q),
        }
        result["exclude"] = {
            str(y): model(g[g.year != y], full=False) for y in g.year.unique()
        }
        if key in ["mid", "small"]:
            result["permutation"] = permute(g, holidays)
        res["cases"][key] = result
        print(key, result["groups"]["all"], result["year"]["combined"])
    data.to_csv(HERE / "daily.csv", index=False, float_format="%.15g")
    (HERE / "results.json").write_text(
        json.dumps(res, indent=1, allow_nan=False) + "\n"
    )


if __name__ == "__main__":
    main()
