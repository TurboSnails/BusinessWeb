"""L-290. Historical attribution only. Never construct trades from the matched outcomes."""

import csv
import gzip
import hashlib
import json
from decimal import ROUND_HALF_UP, Decimal
from pathlib import Path
from statistics import mean

import numpy as np

HERE = Path(__file__).resolve().parent
BASE = HERE.parent
INDEX = BASE / "etf-volume-2026-11-25/inputs.json"
CNY = BASE / "calendar-cn-2026-11-30/results.json"
DAILY = BASE / "short-term-cny-calendar-2026-12-26/daily.csv"
BARS = BASE / "short-term-futures-basis-2026-12-26/contracts.csv.gz"
ORIG = BASE / "short-term-cny-spread-2026-12-26/results.json"
KEYS = ("market20", "spread20", "vol20")
PARTS = ("x", "y", "drift", "exposure", "residual")


def summarize(values):
    a = np.asarray(list(values), dtype=float)
    n = len(a)
    if not n:
        return {"n": 0}
    assert np.isfinite(a).all()
    boot = np.random.default_rng(290).choice(a, (49999, n)).mean(axis=1)
    loo = (a.sum() - a) / (n - 1) if n > 1 else None
    return {
        "n": n,
        "avg": float(a.mean()),
        "median": float(np.median(a)),
        "wins": int((a > 0).sum()),
        "total": float(a.sum()),
        "ci": np.quantile(boot, [0.025, 0.975]).tolist(),
        "loo": [float(loo.min()), float(loo.max())] if loo is not None else None,
    }


def fit(x, y):
    assert len(x) == len(y) == 60 and np.isfinite([x, y]).all() and np.ptp(x) > 0
    slope, intercept = np.linalg.lstsq(
        np.column_stack([x, np.ones(len(x))]), y, rcond=None
    )[0]
    # Independent centered-moment check.
    b = np.dot(x - x.mean(), y - y.mean()) / np.dot(x - x.mean(), x - x.mean())
    assert abs(b - slope) < 1e-9 and abs(intercept - (y.mean() - b * x.mean())) < 1e-10
    return float(slope), float(intercept)


def load_indices():
    targets = json.loads(INDEX.read_bytes())["targets"]

    def prices(code):
        return {
            d: p
            for d, p, *_ in targets[code]["rows"]
            if d >= "2004-12-31" and d[5:] != "01-01" and d != "2018-06-18"
        }

    a, b = prices("H00300"), prices("H00905")
    days = sorted(a)
    assert days == sorted(b)
    px = np.array([[a[d], b[d]] for d in days])
    assert (px > 0).all()
    r = 100 * np.diff(np.log(px), axis=0)
    x, y = r[:, 0], r[:, 1] - r[:, 0]  # r[t] spans closing indices t -> t+1.
    starts = {
        int(d[:4]): days.index(start) - 1
        for d, (start, end) in json.loads(CNY.read_bytes())["cny_windows"].items()
        if d >= "2005"
    }
    skip = np.zeros(len(y), dtype=bool)
    old = {}
    with DAILY.open() as f:
        for row in csv.DictReader(f):
            if row["key"] == "mid" and int(row["phase"]) >= 0:
                old[row["day"]] = float(row["y"])
    for t in starts.values():
        skip[t : t + 6] = True
        np.testing.assert_allclose(
            y[t : t + 6], [old[d] for d in days[t + 1 : t + 7]], atol=1e-10, rtol=0
        )
    assert sum(skip) == len(old) == 132
    return days, x, y, starts, skip


def window(t, days, x, y):
    assert t >= 60 and t + 6 < len(days)
    b, a = fit(x[t - 60 : t], y[t - 60 : t])
    market = float(x[t : t + 6].sum())
    spread = float(y[t : t + 6].sum())
    return {
        "t": t,
        "start": days[t],
        "end": days[t + 6],
        "market20": float(x[t - 20 : t].sum()),
        "spread20": float(y[t - 20 : t].sum()),
        "vol20": float(x[t - 20 : t].std(ddof=1)),
        "x": market,
        "y": spread,
        "beta": b,
        "drift": 6 * a,
        "exposure": b * market,
        "residual": spread - 6 * a - b * market,
    }


def distance(a, b):
    return np.array(
        [
            (a["market20"] - b["market20"]) / 5,
            (a["spread20"] - b["spread20"]) / 5,
            2 * np.log(a["vol20"] / b["vol20"]),
        ]
    )


def choose(event, pool):
    ranked = sorted(
        ((distance(event, p), p) for p in pool),
        key=lambda v: (float(v[0] @ v[0]), v[1]["t"]),
    )
    chosen = []
    for v, p in ranked:
        if all(abs(p["t"] - q["t"]) >= 6 for q in chosen):
            chosen.append(
                {
                    **p,
                    "distance": float(np.linalg.norm(v)),
                    "support": bool(abs(v).max() <= 1),
                }
            )
            if len(chosen) == 3:
                break
    if len(chosen) < 3:
        return {"pool": len(pool), "n": len(chosen), "peers": chosen}
    gap = {k: event[k] - mean(p[k] for p in chosen) for k in KEYS + PARTS}
    assert abs(gap["y"] - sum(gap[k] for k in ("drift", "exposure", "residual"))) < 1e-9
    return {
        "pool": len(pool),
        "n": 3,
        "peers": chosen,
        "full": all(p["support"] for p in chosen),
        "gap": gap,
        "unadjusted": event["y"] - mean(p["y"] for p in pool),
    }


def panels():
    days, x, y, starts, skip = load_indices()
    pool = [
        window(t, days, x, y)
        for t in range(60, len(days) - 6)
        if not skip[t - 60 : t + 6].any()
    ]
    years = []
    for yr, t in starts.items():
        if yr < 2006:
            continue
        event = window(t, days, x, y)
        same = [p for p in pool if int(p["start"][:4]) == yr == int(p["end"][:4])]
        earlier = [p for p in pool if t - 251 <= p["t"] + 6 <= t]
        years.append(
            {
                "year": yr,
                "event": event,
                "same": choose(event, same),
                "earlier": choose(event, earlier),
            }
        )
    assert len(years) == 21
    return years


def by_state(years, which):
    ok = [r for r in years if r[which]["n"] == 3]
    cut = sorted(ok, key=lambda r: -r["event"]["y"])[:2]
    groups = {
        "all": ok,
        "supported": [r for r in ok if r[which]["full"]],
        "drop2": [r for r in ok if r not in cut],
        "early": [r for r in ok if r["year"] < 2016],
        "late": [r for r in ok if r["year"] >= 2016],
    }
    for prior in [False, True]:
        for rising in [False, True]:
            groups[
                ("leader" if prior else "laggard") + ("_up" if rising else "_down")
            ] = [
                r
                for r in ok
                if (r["event"]["spread20"] > 0) == prior
                and (r["event"]["x"] > 0) == rising
            ]
    stats = {}
    for key, rows in groups.items():
        stats[key] = dict(
            years=[r["year"] for r in rows],
            raw=summarize(r["event"]["y"] for r in rows),
            ordinary=summarize(r[which]["unadjusted"] for r in rows),
            **{k: summarize(r[which]["gap"][k] for r in rows) for k in PARTS},
        )
    return {
        "groups": stats,
        "balance": {k: mean(r[which]["gap"][k] for r in ok) for k in KEYS},
        "distance": mean(p["distance"] for r in ok for p in r[which]["peers"]),
        "maxDistance": max(p["distance"] for r in ok for p in r[which]["peers"]),
    }


def fee(price, mult):
    amount = Decimal(str(price)) * mult / 10000
    return float(amount.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)) + 0.4 * mult


def partition(c, f, ic, rf, beta, alpha, cost):
    gap = (c - f) * rf
    loading = c * (beta - 1) * rf
    drift = 6 * alpha * c
    net = c * ic - f * rf - cost
    remainder = c * (ic - beta * rf - 6 * alpha) - cost
    assert abs(net - gap - loading - drift - remainder) < 1e-6
    return {
        "amount": gap,
        "loading": loading,
        "drift": drift,
        "perPoint": 0.01 * (c * beta - f),
        "marketAdjusted": net - gap - loading,
        "residual": remainder,
        "grossResidual": remainder + cost,
    }


def contract_window(w, bars, days):
    pair = w["legs"]
    start, end = pair[0]["start"], pair[0]["end"]
    t = days.index(start)
    assert t >= 61 and days[t + 6] == end
    prior = days[t - 61 : t]
    n, gross, cost, ret, missing, history = [], 0, 0, [], [], []
    for leg, prefix, mult, side in zip(
        pair, ["IC", "IF"], [200, 300], [1, -1], strict=True
    ):
        code = leg["contract"]
        assert code.startswith(prefix) and leg["start"] == start and leg["end"] == end
        op, cl = (bars[d, code][0] for d in [start, end])
        assert [op, cl] == [leg["entry"], leg["exit"]]
        fees = [fee(v, mult) for v in (op, cl)]
        np.testing.assert_allclose(fees, leg["fees"], atol=1e-6, rtol=0)
        pnl = side * mult * (cl - op)
        assert (
            abs(pnl - leg["gross"]) < 1e-6 and abs(pnl - sum(fees) - leg["net"]) < 1e-6
        )
        positions = [bars.get((d, code), (0, 0)) for d in prior]
        missing.extend(
            [
                d + ":" + code
                for d, z in zip(prior, positions, strict=True)
                if min(z) <= 0
            ]
        )
        history.append(np.array([z[0] for z in positions]))
        n.append(mult * op)
        ret.append(cl / op - 1)
        gross += pnl
        cost += sum(fees)
    assert abs(gross - cost - w["net"]) < 0.0051
    out = {
        "start": start,
        "end": end,
        "months": [l["contract"] for l in pair],
        "prev": [prior[0], prior[-1]],
        "missing": missing,
        "net": round(gross - cost, 2),
        "cost": round(cost, 2),
        "gross": round(gross, 2),
        "c": n[0],
        "f": n[1],
        "ic": ret[0],
        "rf": ret[1],
    }
    if not missing:
        ic, rf = (z[1:] / z[:-1] - 1 for z in history)
        b, a = fit(rf, ic)
        out.update(beta=b, alpha=a, **partition(*n, *ret, b, a, cost))
    return out


def futures():
    with gzip.open(BARS, "rt") as f:
        bars = {
            (r["day"], r["code"]): (float(r["open"]), float(r["volume"]))
            for r in csv.DictReader(f)
        }
    days = sorted({d for d, c in bars})
    rows = []
    for old in json.loads(ORIG.read_bytes())["runs"]["open"]["rows"]:
        z = {k: contract_window(w, bars, days) for k, w in old["windows"].items()}
        assert len(z) == 5 and abs(old["net"] - z["cny"]["net"]) < 0.0051
        if not any(w["missing"] for w in z.values()):
            for key, pair in [("A", ["before", "after"]), ("B", ["june", "sept"])]:
                z["cny"][key] = z["cny"]["residual"] - mean(
                    z[k]["grossResidual"] for k in pair
                )
        rows.append({"year": old["year"], "windows": z})
    ok = [r for r in rows if not r["windows"]["cny"]["missing"]]
    reject = sorted(ok, key=lambda r: -r["windows"]["cny"]["net"])[:2]

    def summarize_rows(group):
        data = [r["windows"]["cny"] for r in group]
        return {
            k: summarize(p[k] for p in data if k in p)
            for k in [
                "net",
                "amount",
                "loading",
                "drift",
                "marketAdjusted",
                "residual",
                "A",
                "B",
                "perPoint",
            ]
        }

    return rows, {
        "all": summarize_rows(ok),
        "drop2": summarize_rows([r for r in ok if r not in reject]),
        "dropped": [r["year"] for r in reject],
    }


def main():
    years = panels()
    deals, ft = futures()
    results = {
        "inputs": {
            str(f.relative_to(BASE)): hashlib.sha256(f.read_bytes()).hexdigest()
            for f in [INDEX, CNY, DAILY, BARS, ORIG, HERE / "PLAN.md"]
        },
        "same": by_state(years, "same"),
        "earlier": by_state(years, "earlier"),
        "future": ft,
    }
    for name, data in [
        ("windows", {"years": years, "futures": deals}),
        ("results", results),
    ]:
        (HERE / (name + ".json")).write_text(
            json.dumps(data, allow_nan=False, ensure_ascii=False, indent=2) + "\n"
        )


if __name__ == "__main__":
    main()
