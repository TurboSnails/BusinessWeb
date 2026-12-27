"""L-321. Returns and drawdowns in bp, prices and account balances in USD."""

import gzip
import hashlib
import itertools
import json
from datetime import date
from math import sqrt
from pathlib import Path
from statistics import mean

from scipy.stats import t

HERE = Path(__file__).resolve().parent
DATA = HERE.parent / "short-term-bond-end-2026-12-25/data"
FOMC = HERE.parent / "options-calendar-frontier-2026-12-06/fomc-dates.json"
BLS = HERE.parent / "short-term-bls-2026-12-27/dates.json"
START, END = "2013-01-01", "2026-11-27"
ASSETS = ["SPY", "IEF", "TLT"]


def read(path):
    b = path.read_bytes()
    return json.loads(gzip.decompress(b) if path.suffix == ".gz" else b)


def schedule():
    days = [d for d in read(FOMC)["dates"] if START <= d <= END]
    fed = read(HERE / "fed.json")

    def official(field):
        return {d for page in fed for d in page[field] if START <= d <= END}

    predicted = {d for d in days if int(d[5:7]) % 3 == 0}
    if (
        sorted(set(days)) != days
        or set(days) - official("statements")
        or predicted != official("sep")
    ):
        raise ValueError("Check release schedule")
    return days, predicted, sorted(official("statements") - set(days))


def macro():
    raw = read(BLS)

    def both(*keys):
        return set.intersection(*(set(raw[k]["days"]) for k in keys))

    return both("jobs", "PAYEMS", "UNRATE") | both("cpi", "CPIAUCNS")


def quote(px, d, i):
    op, cl, hi, lo, v, _ = px[d]
    price = [op, cl][i]
    if not (v > 0 and 0 < lo <= price <= hi):
        raise ValueError(d)
    return price


def net(r, bp):
    fee = bp / 10000
    return ((r["sell"] * (1 - fee) + r["div"]) / (r["buy"] * (1 + fee)) - 1) * 10000


def rows(asset, inputs, days, sep):
    px = inputs[asset]["rows"]
    cash = (
        dict(inputs[asset]["events"]["dividends"])
        if asset == "SPY"
        else inputs["cash"][asset]["div"]
    )
    cal = inputs["calendar"]["days"]["XNYS"]
    prev = {d: p for p, d in itertools.pairwise(cal) if START <= d <= END}
    if set(days) - prev.keys():
        raise ValueError("Non-trading meeting date")

    def overnight(d):
        r = {
            "date": d,
            "entry": prev[d],
            "buy": quote(px, prev[d], 1),
            "sell": quote(px, d, 0),
            "div": cash.get(d, 0),
        }
        return dict(r, gross=net(r, 0))

    def weekday(d):
        return date.fromisoformat(d).weekday()

    collision = macro()
    meetings = {}
    controls = {}
    for d in days:
        peers = [
            s
            for s in prev
            if s[:7] == d[:7] and weekday(s) == weekday(d) and s not in days
        ]
        for s in peers:
            controls[s] = overnight(s)
        r = overnight(d)
        b = mean(controls[s]["gross"] for s in peers)
        meetings[d] = dict(
            r,
            sep=d in sep,
            bls=d in collision,
            net=net(r, 5),
            stress=net(r, 10),
            peers=peers,
            B=b,
            residual=r["gross"] - b,
        )
    for d in sorted(sep):
        other = [r for s, r in meetings.items() if s[:4] == d[:4] and s not in sep]
        r = meetings[d]
        r.update(
            A=mean(z["gross"] for z in other),
            adjusted=r["residual"] - mean(z["residual"] for z in other),
        )
    return list(meetings.values()), controls


def cluster(xs, years):
    avg = mean(xs)
    g = len(set(years))
    scores = [
        sum(x - avg for x, y in zip(xs, years) if y == year)
        for year in sorted(set(years))
    ]
    se = sqrt(g / (g - 1) * sum(x * x for x in scores)) / len(xs)
    return {"diff": avg, "se": se, "t": avg / se, "p": float(t.sf(avg / se, g - 1))}


def account(events):
    equity = peak = 100000.0
    drawdown = 0
    trades = []
    for r in events:
        units = int(equity / (r["buy"] * 1.0005))
        balance = equity - units * r["buy"] * 1.0005
        at_entry = balance + units * r["buy"]
        equity = balance + units * (r["sell"] * 0.9995 + r["div"])
        for v in (at_entry, equity):
            peak = max(peak, v)
            drawdown = min(drawdown, v / peak - 1)
        trades.append(
            {
                "date": r["date"],
                "shares": units,
                "entry_value": at_entry,
                "equity": equity,
            }
        )
    yrs = (date.fromisoformat(END) - date.fromisoformat(START)).days / 365.25
    return {
        "end": equity,
        "cagr": ((equity / 100000) ** (1 / yrs) - 1) * 10000,
        "mdd": drawdown * 10000,
        "trades": trades,
    }


def stats(rows, fee="net"):
    def m(k):
        return mean(r[k] for r in rows)

    return {
        "n": len(rows),
        "gross": m("gross"),
        "net": m(fee),
        "win": sum(r[fee] > 0 for r in rows) / len(rows),
        "A": m("A"),
        "B": m("B"),
        "diffA": m(fee) - m("A"),
        "diffB": m(fee) - m("B"),
        "adjusted": m("adjusted"),
    }


def summarize(meetings):
    events = [r for r in meetings if r["sep"]]
    groups = {
        "all": events,
        "pre": [r for r in events if r["date"] < "2019"],
        "post": [r for r in events if r["date"] >= "2019"],
        "trim": sorted(events, key=lambda r: r["net"])[:-5],
        "clean": [r for r in events if not r["bls"]],
    }
    table = {key: stats(v) for key, v in groups.items()}
    table["stress"] = stats(events, "stress")
    by_year = {
        y: stats([r for r in events if r["date"][:4] == y])
        for y in sorted({r["date"][:4] for r in events})
    }
    tests = {
        k: cluster([r["net"] - r[k] for r in events], [r["date"][:4] for r in events])
        for k in ["A", "B"]
    }
    fields = ["net", "diffA", "diffB"]
    checks = {
        "size": len(events) >= 45
        and min(len(groups[g]) for g in ["pre", "post"]) >= 20,
        "edge": min(table["all"][f] for f in fields) >= 5,
        "robust": min(
            table[k][f] for k in ["pre", "post", "trim", "stress"] for f in fields
        )
        > 0,
        "adjusted": table["all"]["adjusted"] > 0,
        "t": min(z["t"] for z in tests.values()) >= 3,
    }
    return {
        "summary": table,
        "years": by_year,
        "tests": tests,
        "p": max(z["p"] for z in tests.values()),
        "checks": checks,
        "account": account(events),
    }


def holm(results):
    high = 0
    for i, v in enumerate(sorted(results.values(), key=lambda r: r["p"])):
        high = max(high, min(1, (len(results) - i) * v["p"]))
        v["holm"] = high
        v["checks"]["holm"] = high <= 0.05
        v["observe"] = all(v["checks"].values())


def main():
    days, sep, other = schedule()
    files = {k: DATA / (k + ".json.gz") for k in [*ASSETS, "calendar", "cash"]}
    inputs = {k: read(p) for k, p in files.items()}
    hashes = {
        str(p.relative_to(HERE.parent)): hashlib.sha256(p.read_bytes()).hexdigest()
        for p in [*files.values(), FOMC, BLS, HERE / "fed.json", HERE / "PLAN.md"]
    }
    results = {}
    detail = {}
    for asset in ASSETS:
        meetings, controls = rows(asset, inputs, days, sep)
        results[asset] = summarize(meetings)
        detail[asset] = {"meetings": meetings, "controls": controls}
    holm(results)
    out = {
        "sha256": hashes,
        "scheduled": len(days),
        "sep": len(sep),
        "other_releases": other,
        "results": results,
    }
    (HERE / "results.json").write_text(
        json.dumps(out, indent=2, allow_nan=False) + "\n"
    )
    (HERE / "nights.json.gz").write_bytes(
        gzip.compress(json.dumps(detail, allow_nan=False).encode(), mtime=0)
    )
    for k, r in results.items():
        print(k, r["summary"]["all"], r["holm"], r["observe"])


if __name__ == "__main__":
    main()
