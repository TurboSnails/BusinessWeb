"""L-298. US-traded single-market ETFs when the home market is closed. Returns in bp."""

import gzip
import hashlib
import json
import sys
from bisect import bisect_right
from collections import defaultdict
from datetime import date, timedelta
from statistics import mean

import numpy as np

from fetch298 import BASE, HERE, SYMBOLS, source

sys.path.insert(0, str(BASE.parent / "short-term-bls-2026-12-27"))
# isort: split
from run288 import holm, net

FUNDS = [k for k in SYMBOLS if k != "US"]
CAL = BASE.parent / "short-term-bond-end-2026-12-25/data/calendar.json.gz"
MONTHS = 155
SIDES = ["weak", "strong"]


def read(path):
    with gzip.open(path) as f:
        return json.load(f)


def packed(name, rows):
    (HERE / name).write_bytes(
        gzip.compress(
            json.dumps(rows, allow_nan=False, separators=(",", ":")).encode(), mtime=0
        )
    )


def subset(schedule, left, right):
    return schedule[bisect_right(schedule, left) : bisect_right(schedule, right)]


def moves(data, p, t, u):
    bars = data["bars"]
    a, o, b = (bars[d] for d in (p, t, u))
    for z in (a, o, b):
        assert (
            all(z)
            and 0 < z[3] <= min(z[:2]) <= max(z[:2]) <= z[2]
            and z[4] > 0
            and z[5] > 0
        )
    cash = data["actions"]["dividends"]
    div = cash.get(u, 0)
    return {
        "gap": ((o[0] + cash.get(t, 0)) / a[1] - 1) * 1e4,
        "intra": (o[1] / o[0] - 1) * 1e4,
        "night": ((b[0] + div) / o[1] - 1) * 1e4,
        "next": ((b[1] + div) / o[1] - 1) * 1e4,
        "vol": max(1e5 / (o[1] * o[4]), 1e5 / (o[1] * b[4])),
    }


def panel():
    assert (
        hashlib.sha256((HERE / "us.json.gz").read_bytes())
        .hexdigest()
        .startswith("5ca38b3587f3332f")
    )
    us = read(HERE / "us.json.gz")
    days = [d for d in read(CAL)["days"]["XNYS"] if "2014" <= d <= "2026-11-27"]
    local = read(BASE / "markets.json.gz")
    cals = read(BASE / "calendar.json.gz")["days"]
    calendar = {}
    out = {}
    spy = {t: moves(us["SPY"], p, t, u) for p, t, u in zip(days, days[1:], days[2:])}
    for k in FUNDS:
        etf, idx, clock = source.MARKETS[k]
        schedule = cals[clock]
        quote = local[etf]["bars"]
        actual = {d for d, b in quote.items() if b[4] and b[4] > 0}
        index = {d for d, v in local[idx]["bars"].items() if v and v > 0}
        assert schedule == sorted(set(schedule))
        closed_conflict = sorted(
            d for d in (actual | index) - set(schedule) if days[0] < d <= days[-1]
        )
        open_conflict = sorted(
            d for d in set(schedule) - (actual & index) if days[0] < d <= days[-1]
        )
        calendar[k] = {"closedWithQuote": closed_conflict, "openNoQuote": open_conflict}
        conflicts = set(closed_conflict + open_conflict)
        out[k] = {}
        for p, t, u in zip(days, days[1:], days[2:]):
            times = subset(schedule, p, t)
            if times and times != [t]:
                continue
            r = moves(us[SYMBOLS[k]], p, t, u)
            excess = r["gap"] - spy[t]["gap"]
            clean = not any(p < d <= t for d in conflicts)
            out[k][t] = {
                **r,
                "rel": excess,
                "bucket": bisect_right([-50, 0, 50], excess),
                "closed": not times,
                "valid": clean,
                "nextOpen": bool(subset(schedule, t, u)),
                "sell": u,
                "benchmark": spy[t]["night"],
                "benchmarkNext": spy[t]["next"],
            }
    return days, out, calendar


def events(panel, mode="main"):
    allrows = []
    for k, book in panel.items():
        control = defaultdict(list)
        for d, r in book.items():
            if not r["closed"] and (mode != "main" or r["valid"]):
                control[r["bucket"], date.fromisoformat(d).weekday()].append(d)
        for d, r in book.items():
            if not r["closed"] or (mode != "calendar" and not r["valid"]):
                continue
            dt = date.fromisoformat(d)
            a, b = [str(dt + timedelta(weeks=x)) for x in (-26, 26)]
            matches = [c for c in control[r["bucket"], dt.weekday()] if a <= c <= b]
            row = {
                **r,
                "day": d,
                "market": k,
                "matches": matches,
                "side": "weak" if r["rel"] < 0 else "strong",
            }
            if matches:
                for name in ["night", "next"]:
                    row["base" + name] = mean(book[c][name] for c in matches)
            allrows.append(row)
    return sorted(allrows, key=lambda r: (r["day"], r["market"]))


def group(rows, side, market, omit=""):
    dates = defaultdict(list)
    for r in rows:
        if r["side"] == side and r["market"] != omit and market in ["ALL", r["market"]]:
            dates[r["day"]].append(r)
    out = []
    for d, grp in dates.items():

        def avg(key, grp=grp):
            return mean(t[key] for t in grp)

        r = {
            "day": d,
            "sell": grp[0]["sell"],
            "members": [z["market"] for z in grp],
            "gross": avg("night"),
            "net": net(avg("night")),
            "vol": max(z["vol"] for z in grp) / len(grp),
            "intra": avg("intra"),
        }
        if all(z["matches"] for z in grp):
            for label, base, bnext in [
                ("A", avg("basenight"), avg("basenext")),
                ("B", avg("benchmark"), avg("benchmarkNext")),
            ]:
                r[label] = r["net"] - base
                r[label + "same"] = r["net"] - net(base)
                r[label + "double"] = net(r["gross"], 10) - base
                r[label + "next"] = net(avg("next")) - bnext
        out.append(r)
    return out


def blocks():
    shifts = np.random.default_rng(298).integers(
        MONTHS, size=(19999, (MONTHS + 6) // 7), dtype=np.int32
    )
    return ((shifts[:, :, None] + np.arange(7, dtype=np.int32)) % MONTHS).reshape(
        19999, -1
    )[:, :MONTHS]


def infer(rows, label, idx):
    values = np.array([r[label] for r in rows])
    mu = values.mean()
    months = [(int(r["day"][:4]) - 2014) * 12 + int(r["day"][5:7]) - 1 for r in rows]
    score = np.bincount(months, weights=values - mu, minlength=MONTHS)
    weight = np.bincount(months, minlength=MONTHS)
    assert len(score) == MONTHS
    v = score @ score + 2 * sum(
        (1 - i / 7) * (score[i:] @ score[:-i]) for i in range(1, 7)
    )
    denom = weight[idx].sum(axis=1)
    assert min(denom) > 0
    null = score[idx].sum(axis=1) / denom
    return {
        "mean": float(mu),
        "t": float(mu * len(rows) / np.sqrt(v)),
        "p": float((1 + (null >= mu).sum()) / 20000),
        "ci": (mu - np.quantile(null, [0.975, 0.025])).tolist(),
    }


def account(rows, days):
    wealth = high = 100000.0
    dd = 0.0
    last = ""
    for r in rows:
        assert r["day"] >= last and r["sell"] > r["day"]
        wealth *= 1 + r["net"] / 1e4
        high = max(high, wealth)
        dd = min(dd, wealth / high - 1)
        last = r["sell"]
    years = (date.fromisoformat(days[-1]) - date.fromisoformat(days[0])).days / 365.25
    return {
        "balance": wealth,
        "annual": (wealth / 100000) ** (1 / years) - 1,
        "drawdown": dd,
        "peakShare": max(r["vol"] for r in rows),
    }


def pair(book, suffix=""):
    return [mean(z[label + suffix] for z in book if label in z) for label in "AB"]


def run():
    days, p, calendar = panel()
    main, relaxed, only = [events(p, m) for m in ("main", "relaxed", "calendar")]
    idx = blocks()
    tests = {}
    books = {}
    for side in SIDES:
        for market in ["ALL", *FUNDS]:
            key = market + "_" + side
            rows = group(main, side, market)
            books[key] = rows
            m = [z for z in rows if "A" in z]
            a = [z for z in m if z["day"] < "2020"]
            b = [z for z in m if z["day"] >= "2020"]
            stats = {
                "trades": len(rows),
                "matched": len(m),
                "earlyN": len(a),
                "lateN": len(b),
                "net": mean(z["net"] for z in m),
                "allNet": mean(z["net"] for z in rows),
                "gross": mean(z["gross"] for z in m),
                "intra": mean(z["intra"] for z in m),
                "win": mean(z["net"] > 0 for z in rows),
                "account": account(rows, days),
                "same": pair(m, "same"),
                "relaxed": pair(group(relaxed, side, market)),
            }
            stats.update({label: infer(m, label, idx) for label in "AB"})
            checks = {
                "early": pair(a),
                "late": pair(b),
                "trim": [mean(sorted(z[label] for z in m)[:-5]) for label in "AB"],
                "double": pair(m, "double"),
                "next": pair(m, "next"),
                "calendar": pair(group(only, side, market)),
            }
            if market == "ALL":
                checks.update(
                    {"omit" + k: pair(group(main, side, market, k)) for k in FUNDS}
                )
            tests[key] = {**stats, "checks": checks}
    for key, pvalue in holm(
        {k: max(t["A"]["p"], t["B"]["p"]) for k, t in tests.items()}
    ).items():
        t = tests[key]
        t["holm"] = pvalue
        t["watch"] = bool(
            pvalue <= 0.05
            and t["matched"] >= 60
            and min(t["earlyN"], t["lateN"]) >= 15
            and min(t["net"], t["allNet"]) > 0
            and t["account"]["balance"] > 1e5
            and all(t[l]["mean"] >= 10 and t[l]["t"] >= 3 for l in "AB")
            and min(map(min, t["checks"].values())) > 0
        )
    diag = {}
    for side in SIDES:
        for state in (True, False):
            z = [r for r in main if r["side"] == side and r["nextOpen"] == state]
            diag[side + str(state)] = {
                "n": len(z),
                "gross": mean(r["night"] for r in z),
                "day": mean(r["intra"] for r in z),
            }
    packed("trades.json.gz", books)
    packed("matches.json.gz", main)
    (HERE / "results.json").write_text(
        json.dumps(
            {
                "days": [days[0], days[-1]],
                "dates": len(days),
                "calendar": calendar,
                "diagnosis": diag,
                "n": len(main),
                "calendarN": len(only),
                "tests": tests,
            },
            indent=2,
            allow_nan=False,
        )
        + "\n"
    )


if __name__ == "__main__":
    run()
