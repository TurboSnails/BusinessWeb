"""L-361. Exact rational payoffs and probability bounds for a single subscription account."""

import csv
import json
import math
import sys
from datetime import date
from decimal import Decimal

import numpy as np
from source361 import HERE, SALE, issues

sys.path.insert(0, str(SALE))
import sale314 as sale

BUDGET = HERE.with_name("short-term-cb-budget-2026-12-28")
# One price tick is 0.001 per bond and each lot has ten bonds.
SCALE = 365 * 1_000_000
CENT = SCALE // 100
RUNS = 100000
MODES = {
    "open": "首日开盘",
    "low": "首日最低",
    "late": "次日最低",
    "worst": "两日较差",
    "stress": "较差再扣 0.5%",
}
GROUPS = {
    "full": (1000, False),
    "half": (500, False),
    "small": (100, False),
    "large": (100, True),
}


def tick(price):
    value = Decimal(str(price)) * 1000
    assert value == int(value)
    return int(value)


def payoff(price, days, fee=15):
    return price * (10000 - fee) * 365 - (1000 * 365 + 20 * days) * 1_000_000


def audit_day(code, d, tape, primary, other):
    ds, o, c, h, l, v = primary[:6]
    assert ds == d and float(v) > 0
    o, c, h, l = map(tick, [o, c, h, l])
    assert l > 0 and l <= min(o, c) <= max(o, c) <= h
    old_open, old_close, old_volume = tape[d]
    assert (o, c) == (old_open, old_close) and old_volume > 0
    assert abs(float(v) * 10 - old_volume) <= 10
    also = other.get(d)
    high2 = low2 = None
    if also:
        assert tick(also["open"]) == o and tick(also["close"]) == c, (code, d)
        high2, low2 = tick(also["high"]), tick(also["low"])
        assert float(also["volume"]) > 0 and 0 < low2 <= min(o, c) <= max(o, c) <= high2
    return {
        "date": d,
        "open": o,
        "close": c,
        "high": h,
        "low": l,
        "volume": int(old_volume),
        "otherHigh": high2,
        "otherLow": low2,
        "useLow": min(l, low2) if low2 is not None else l,
    }


def load(secondary=None):
    data = sale.load("checks")
    other = sale.load("alt")
    calendar, books, _ = sale.prep(data["issues"])
    if secondary is None:
        secondary = json.loads((HERE / "daily.json").read_text())
    with (BUDGET / "issues.csv").open() as f:
        ref = list(csv.DictReader(f))
    raw = sorted(issues(), key=lambda u: (u["sub"], u["code"]))
    assert len(ref) == len(raw) == len({v["code"] for v in raw}) == 359
    assert set(secondary) <= {v["code"] for v in raw}
    blocks = json.loads((BUDGET / "blocks.json").read_text())
    records = []
    for i, (r, b) in enumerate(zip(raw, ref, strict=True)):
        k = r["code"]
        assert all(r[c] == b[c] for c in ["code", "sub", "listing", "pay"])
        j = calendar.index(r["listing"])
        checks = data["checks"][k]
        src = other[k] if k in other else checks["qq"]
        dates = calendar[j : j + 2]
        prices = secondary.get(k, {}).get("days", [])
        assert len(prices) == len({x["day"] for x in prices})
        lookup = {x["day"]: x for x in prices}
        days = [
            audit_day(k, d, books[k], src[1][a], lookup) for a, d in enumerate(dates)
        ]
        one, two = days
        assert (
            one["open"] == tick(r["open"])
            and 56700 <= one["useLow"] <= one["high"] <= 157300
        )
        bound, upper = sale.bounds(one["close"])
        assert bound <= two["useLow"] <= two["high"] <= upper
        costs = [
            (date.fromisoformat(d) - date.fromisoformat(r["pay"])).days for d in dates
        ]
        assert costs[0] == int(r["days"]) and costs[1] > costs[0] > 0
        quotes = {
            "open": (one["open"], costs[0]),
            "low": (one["useLow"], costs[0]),
            "late": (two["useLow"], costs[1]),
        }
        worst = min(["low", "late"], key=lambda key: payoff(*quotes[key]))
        quotes["worst"] = quotes["stress"] = quotes[worst]
        gain = {
            key: payoff(*prices, fee=65 if key == "stress" else 15)
            for key, prices in quotes.items()
        }
        assert abs(gain["open"] / SCALE - float(r["gain"])) < 1e-9
        n, w = int(r["units"]), int(r["wins"])
        masses = {int(width): values[i] for width, values in blocks.items()}
        for width, p in masses.items():
            assert len(p) <= 256
            assert sum(p) == n - width + 1 and min(p) >= 0
            assert (
                abs(
                    sum(j * count for j, count in enumerate(p)) / sum(p)
                    - float(b[f"mu{width}"])
                )
                < 1e-12
            )
        records.append(
            {
                "code": k,
                "name": r["name"],
                "year": r["sub"][:4],
                "sub": r["sub"],
                "pay": r["pay"],
                "market": r["market"],
                "large": int(b["face"]) >= 10**9,
                "days": days,
                "alt": k in other,
                "cap": one["open"] == 130000,
                "hour": bool(r["low"]),
                "floor": bound == two["useLow"],
                "costs": costs,
                "choose": worst,
                "rate": w / n,
                "masses": masses,
                "gain": gain,
                "recovery": quotes["worst"][0] * 9985 * 365,
            }
        )
    return records


def loss_bound(values, masses, charge, up):
    """CDF at strict loss threshold. Shift each payoff by its minimum before pruning."""
    terms = []
    target = 100 * charge * len(values)
    for value, weights in zip(values, masses, strict=True):
        cents = [
            -((-j * value) // CENT) if up else j * value // CENT
            for j in range(len(weights))
        ]
        base = min(cents)
        target -= base
        terms.append(([v - base for v in cents], weights))
    if target <= 0:
        return 0.0
    prob = np.ones(1)
    for shifts, weights in terms:
        updated = np.zeros(min(target, len(prob) + max(shifts)))
        total = sum(weights)
        for offset, count in zip(shifts, weights, strict=True):
            size = min(len(prob), target - offset)
            if count > 0 and size > 0:
                updated[offset : offset + size] += prob[:size] * (count / total)
        prob = updated
    return float(prob.sum())


def distribution(rows, width, draws, mode):
    values = [row["gain"][mode] for row in rows]
    masses = [r["masses"][width] for r in rows]
    weights = [width * r["rate"] for r in rows]
    exact = [sum(i * v for i, v in enumerate(m)) / sum(m) for m in masses]
    exp = sum(g * w / SCALE for g, w in zip(values, weights, strict=True))
    actual = sum(g * w / SCALE for g, w in zip(values, exact, strict=True))
    sim = np.zeros(RUNS, dtype=np.int64)
    variance = 0.0
    for i, (g, m) in enumerate(zip(values, masses, strict=True)):
        sim += draws[i].astype(np.int64) * g
        variance += (
            sum((j - exact[i]) ** 2 * v for j, v in enumerate(m))
            / sum(m)
            * (g / SCALE) ** 2
        )
    outcomes = sim / SCALE
    assert abs(outcomes.mean() - actual) < 6 * math.sqrt(variance / RUNS) + 1e-9
    losses = {}
    for fee in [0, 1]:
        lo = loss_bound(values, masses, fee, True)
        hi = loss_bound(values, masses, fee, False)
        assert lo <= hi + 1e-13 and -1e-13 <= lo <= hi + 1e-13 <= 1 + 1e-11
        losses[str(fee)] = [lo, hi, float((outcomes < fee * len(values)).mean())]
    neg = [i for i, g in enumerate(values) if g < 0]
    return {
        "net": exp,
        "byStart": actual,
        "mean": exp / len(rows),
        "negative": len(neg),
        "lossShare": sum(weights[i] for i in neg) / sum(weights),
        "hitLoss": 1 - math.prod(masses[i][0] / sum(masses[i]) for i in neg),
        "q": np.quantile(outcomes, [0.05, 0.5, 0.95], method="inverted_cdf").tolist(),
        "mc": float(outcomes.mean()),
        "loss": losses,
    }


def summary(rows, width, draws):
    return {
        "n": len(rows),
        "hands": sum(r["rate"] * width for r in rows),
        "zero": math.prod(
            r["masses"][width][0] / sum(r["masses"][width]) for r in rows
        ),
        "modes": {m: distribution(rows, width, draws, m) for m in MODES},
    }


def outage(rows):
    net = sum(r["gain"]["worst"] * r["rate"] * 1000 / SCALE for r in rows)
    ordered = sorted(rows, key=lambda r: (-r["recovery"] * r["rate"], r["code"]))
    effect = []
    for r in ordered:
        lost = r["recovery"] * r["rate"] * 1000 / SCALE
        net -= lost
        effect.append({"name": r["name"], "code": r["code"], "loss": lost, "net": net})
        if net <= 0:
            break
    return effect


def breakdown(rows):
    result = {}
    for k in [
        "all",
        "cap",
        "hour",
        "missing",
        "capMissing",
        "other",
        "floor",
        "SH",
        "SZ",
    ]:
        sub = [
            r
            for r in rows
            if {
                "all": True,
                "cap": r["cap"],
                "hour": r["hour"],
                "missing": not r["hour"],
                "capMissing": r["cap"] and not r["hour"],
                "other": not r["cap"],
                "floor": r["floor"],
                "SH": r["market"] == "SH",
                "SZ": r["market"] == "SZ",
            }[k]
        ]
        result[k] = dict(
            n=len(sub),
            hands=sum(r["rate"] * 1000 for r in sub),
            **{
                m: sum(r["rate"] * 1000 * r["gain"][m] / SCALE for r in sub)
                for m in MODES
            },
        )
    result["floorWipe"] = result["all"]["late"] - sum(
        r["rate"] * 1000 * r["days"][1]["useLow"] * 0.009985 for r in rows if r["floor"]
    )
    return result


def run(rows):
    out = {}
    years = sorted({r["year"] for r in rows})
    mask = {k: np.array([r["year"] == k for r in rows]) for k in years}
    rng = np.random.default_rng(361)
    draws = {w: np.empty((len(rows), RUNS), dtype=np.uint8) for w in (100, 500, 1000)}
    for i, r in enumerate(rows):
        uniform = rng.random(RUNS)
        for width, d in draws.items():
            p = r["masses"][width]
            d[i] = np.searchsorted(np.cumsum(p) / sum(p), uniform, side="right")
    old = json.loads((BUDGET / "results.json").read_text())
    for k, (width, large) in GROUPS.items():
        out[k] = {}
        eligible = np.array([not large or row["large"] for row in rows])
        for key, select in {"all": eligible, **mask}.items():
            idx = np.flatnonzero(select & eligible)
            selected = [rows[i] for i in idx]
            out[k][key] = summary(selected, width, draws[width][idx])
        assert (
            abs(
                out[k]["all"]["modes"]["open"]["byStart"]
                - old[str(width)]["B" if large else "A"]["before"]
            )
            < 1e-7
        )
        print(k, flush=True)
    return {"groups": out, "breakdown": breakdown(rows), "outage": outage(rows)}


def write(name, data):
    (HERE / name).write_text(
        json.dumps(data, indent=2, ensure_ascii=False, allow_nan=False) + "\n"
    )


if __name__ == "__main__":
    rows = load()
    write("prices.json", rows)
    write("results.json", run(rows))
