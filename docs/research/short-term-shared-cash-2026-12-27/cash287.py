"""L-287. Replay frozen orders with separate collateral, interest and cash ledgers."""

import csv
import gzip
import hashlib
import json
from collections import Counter
from datetime import date
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parent
LAB = ROOT.parent
FILES = {
    k: LAB / f"short-term-{name}-2026-12-{day}" / file
    for k, name, day, file in [
        ("full", "cb-combined", 26, "books.json.gz"),
        ("partial", "cb-partials", 26, "books.json.gz"),
        ("spread", "cny-spread", 26, "results.json"),
        ("gc", "repo", 25, "overnight.csv.gz"),
        ("clock", "repo-clock", 26, "panel.csv.gz"),
    ]
}
CAP = 3_000_000
END = "2026-11-27"


def read(k):
    with gzip.open(FILES[k], "rt") as f:
        return list(csv.DictReader(f))


def principal(d, cash, limit):
    unit = 100000 if d < "2022-05-16" else 1000
    return min(limit, max(0, int((cash - 1000) // unit) * unit))


def income(amount, rate, span):
    # rates in 0.001 percentage points, half up in cents
    assert amount % 1000 == 0 and rate >= 0 and span > 0
    n = amount // 1000
    return ((rate * n * span + 182) // 365 - n) / 100


def iso(s):
    return f"{s[:4]}-{s[4:6]}-{s[6:]}"


def convert(book, partial):
    scale = 10**6 if partial else 1
    held = Counter()
    bought = Counter()
    sold = Counter()
    bad = Counter()
    for o in book["orders"]:
        if o["status"] not in ("fill", "miss"):
            continue
        d = o["entry"]
        held[d] += 100000
        if o["status"] == "miss":
            continue
        bought[d] += o["cost"] / scale
        if partial:
            for side, rate in [("buys", -1003), ("sales", 997)]:
                for p in o[side]:
                    day = p["date"]
                    if side == "sales":
                        sold[day] += p["qty"] * rate * p["price"] / scale
                    else:
                        assert day == d and p["time"] <= "11:30"
                    bad[day] += p["qty"] * rate * p["bad"] / scale
        else:
            sold[o["end"]] += o["cost"] + o["pnl"]
    cash = nav = badcash = 1e6
    mark = 0
    rows = {}
    short = {}
    for d, c, m, v in book["nav"]:
        assert cash + 1e-5 >= held[d] >= bought[d] - 1e-5
        assert (
            abs(cash - bought[d] + sold[d] - c / scale) < 1e-5 and abs(c + m - v) < 1e-4
        )
        if partial and badcash + 1e-5 < held[d]:
            short[d] = round(held[d] - badcash, 2)
        rows[d] = {
            "cb": v / scale - nav,
            "occupied": bool(mark or m or bought[d] or sold[d]),
            "reserved": held[d],
            "morning": cash,
            "cbLoan": principal(d, round(cash - held[d], 6), 900000),
        }
        cash, mark, nav = c / scale, m / scale, v / scale
        badcash += bad[d]
    assert not mark and d == END
    risk = None
    if partial:
        assert (
            abs(
                badcash - 1e6 - sum(o.get("adverse", 0) for o in book["orders"]) / scale
            )
            < 1e-5
        )
        risk = {
            "pnl": round(badcash - 1e6, 2),
            "first": next(iter(short), None),
            "days": len(short),
            "gap": max(short.values(), default=0),
        }
    return rows, risk


def futures(days, events, pad):
    out = {}
    cash = 2e6
    stats = []
    for ev in events:
        w = ev["windows"]["cny"]
        path = w["path"]
        legs = w["legs"]
        entry = iso(path[0]["day"])
        if not days[0] <= entry <= days[-1]:
            continue
        i = days.index(entry)
        j = days.index(iso(path[-1]["day"]))
        assert j - i == 6 and i >= 2 + pad and j + pad < len(days)
        pre = sum(z["preNotional"] for z in legs)
        take = pre / 2 <= cash and min(z["volumes"][0] for z in legs) >= 100
        start = cash
        origin = path[0]["equity"] - path[0]["gross"] + path[0]["fees"]
        free = [cash - pre / 2]
        full = [cash - pre]
        stress = []
        for k in range(i - 2 - pad, j + pad + 1):
            d = days[k]
            assert d not in out
            change = margin = 0
            if take and i <= k <= j:
                p = path[k - i]
                assert iso(p["day"]) == d
                change = round(p["gross"] - p["fees"], 2)
                cash = round(cash + change, 2)
                assert abs(cash - start - (p["equity"] - origin)) < 1e-5
                margin = p["margin"]
                free.append(cash - margin)
                full.append(cash - 2 * margin)
                stress.append(p["stressFree"] - origin + start)
            out[d] = {"fut": change, "margin": margin, "window": take and i <= k <= j}
        if take:
            assert abs(cash - start - w["net"]) < 1e-6
        stats.append(
            {
                "entry": entry,
                "exit": days[j],
                "taken": take,
                "pnl": round(cash - start, 2),
                "free": round(min(free), 2),
                "full": round(min(full), 2),
                "stress": round(min(stress), 2) if stress else None,
            }
        )
    return out, stats


def account(cb, events, gc, clock, pad=0, when="close"):
    days = list(cb)
    blocked, stats = futures(days, events, pad)
    rows = []
    prior = [0] * 4
    cash = 2e6
    missing = 0
    for i, d in enumerate(days):
        z = cb[d]
        r = gc[d]
        if i + 2 < len(days):
            assert r["usable"] == days[i + 1] and r["withdraw"] == days[i + 2]
        span = int(r["span"])
        assert (
            span
            == (
                date.fromisoformat(r["withdraw"]) - date.fromisoformat(r["usable"])
            ).days
        )
        q = blocked.get(d, {"fut": 0, "margin": 0, "window": False})
        rate = int(r["close_rate"])
        if when != "close" and i + 2 < len(days):
            if d in clock:
                rate = int(clock[d][when])
            else:
                missing += 1
        cash += q["fut"]
        loans = (
            [
                900000,
                z["cbLoan"],
                1900000,
                0 if d in blocked else principal(d, cash, 1900000),
            ]
            if r["withdraw"] <= END
            else [0] * 4
        )
        assert not (q["window"] and loans[-1])
        a, b, c, e = prior
        prior = [income(x, rate, span) for x in loans]
        A = a + c
        B = z["cb"] + b + c
        C = q["fut"] + a + e
        D = z["cb"] + q["fut"] + b + e
        assert abs(D + A - B - C) < 1e-6
        rows.append(
            dict(
                day=d,
                **{k: v for k, v in z.items() if k != "cbLoan"},
                **q,
                blocked=d in blocked,
                loans=loans,
                rate=rate,
                span=span,
                cbLost=a - b,
                futLost=c - e,
                A=A,
                B=B,
                C=C,
                D=D,
                x=B - A,
                y=C - A,
                excess=D - A,
            )
        )
    assert not any(prior)
    return rows, stats, missing


def total(rows, k):
    return round(sum(r[k] for r in rows), 2)


def overview(rows):
    y = (date.fromisoformat(END) - date.fromisoformat(rows[0]["day"])).days / 365.25
    result = {}
    for k in "ABCD":
        a = CAP + np.cumsum([0] + [r[k] for r in rows])
        dd = a / np.maximum.accumulate(a) - 1
        result[k] = {
            "profit": total(rows, k),
            "annual": round(float((a[-1] / CAP) ** (1 / y) - 1), 7),
            "dd": round(float(dd.min()), 7),
            "trough": rows[int(dd.argmin()) - 1]["day"] if dd.min() < 0 else None,
        }
    return result


def summary(rows):
    annual = {}
    months = Counter()
    for r in rows:
        months[r["day"][:7]] += r["excess"]
    for year in sorted({r["day"][:4] for r in rows}):
        a = [r for r in rows if r["day"].startswith(year)]
        annual[year] = {
            k: total(a, k)
            for k in ("cb", "cbLost", "fut", "futLost", "A", "x", "y", "excess", "D")
        }

    def corr(rs):
        if len(rs) < 2 or any(len({r[k] for r in rs}) < 2 for k in "xy"):
            return None
        return round(float(np.corrcoef([[r[k] for r in rs] for k in "xy"])[0, 1]), 5)

    w = [r for r in rows if r["window"]]
    f = [r for r in w if r["occupied"]]
    return {
        "start": rows[0]["day"],
        "end": END,
        "n": len(rows),
        "accounts": overview(rows),
        "annual": annual,
        "totals": {k: total(rows, k) for k in annual[year]},
        "blocked": sum(r["blocked"] for r in rows),
        "days": len(w),
        "overlap": len(f),
        "bothDown": sum(r["x"] < 0 and r["y"] < 0 for r in f),
        "allCorr": corr(rows),
        "windowCorr": corr(w),
        "overlapCorr": corr(f),
        "top": {k: round(v, 2) for k, v in months.most_common(3)},
        "exTop": round(
            sum(months.values()) - sum(v for k, v in months.most_common(3)), 2
        ),
    }


def run():
    gc = {r["day"]: r for r in read("gc") if r["market"] == "H"}
    clock = {r["day"]: r for r in read("clock") if r["valid"] == "True"}
    events = json.loads(FILES["spread"].read_text())["runs"]["open"]["rows"]
    out = {}
    daily = {}
    for label, key in [
        ("full", "all-strict-30-100-keep"),
        ("1%", "2023-09-18_60_100"),
        ("0.1%", "2023-09-18_60_1000"),
    ]:
        part = label != "full"
        with gzip.open(FILES["partial" if part else "full"]) as fh:
            book = json.load(fh)[key]["NMR"]
        cb, risk = convert(book, part)
        rows, stats, _ = account(cb, events, gc, clock)
        daily[label] = [
            {k: round(v, 6) if type(v) == float else v for k, v in r.items()}
            for r in rows
        ]
        res = summary(rows)
        padded = account(cb, events, gc, clock, 2)[0]
        res.update(stress=risk, events=stats, padded=total(padded, "D"))
        if part:
            for t in ["H13", "H15"]:
                alt, _, missing = account(cb, events, gc, clock, when=t)
                res[t] = dict(
                    missing=missing, **{k: total(alt, k) for k in ["A", "D", "excess"]}
                )
        out[label] = res
    return out, daily


if __name__ == "__main__":
    out, daily = run()
    hashes = {k: hashlib.sha256(p.read_bytes()).hexdigest() for k, p in FILES.items()}
    (ROOT / "results.json").write_text(
        json.dumps({"hashes": hashes, "books": out}, indent=2) + "\n"
    )
    (ROOT / "daily.json.gz").write_bytes(
        gzip.compress(json.dumps(daily, separators=(",", ":")).encode(), mtime=0)
    )
    for k, v in out.items():
        print(k, {a: b for a, b in v.items() if a not in ("events", "annual")})
