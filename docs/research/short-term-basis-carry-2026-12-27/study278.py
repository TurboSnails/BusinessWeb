"""L-278. CNY, index points and basis points, no cash yield."""

import csv
import gzip
import json
import math
from datetime import date
from decimal import ROUND_HALF_UP, Decimal
from statistics import mean

import numpy as np

from fetch278 import HERE, SYMBOLS

A = HERE.parent
EX = A / "short-term-expiry-2026-12-25/cffex.csv"
FUT = A / "short-term-roll-2026-12-26/contracts.csv.gz"
ACT = A / "short-term-etf-dividend-2026-12-25/actions.json.gz"
FUNDS = A / "etf-adjust-audit-2026-11-30/inputs-raw.json.gz"
CAP = 3000000


def source():
    data = json.loads(gzip.decompress((HERE / "market.json.gz").read_bytes()))
    sina = data["sina"]
    days = sorted(sina["000300"])
    qc = {}
    for c, q in sina.items():
        t = data["tencent"][c]
        assert q.keys() == t.keys()
        err = max(abs(v - w) for d in q for v, w in zip(q[d][:4], t[d][:4]))
        assert err < 0.005001 if c.startswith("0") else err == 0
        qc[c] = [len(q), err, sorted(set(days) - q.keys())]
    actions = json.loads(gzip.decompress(ACT.read_bytes()))
    cash = {(r["code"], r["ex"].replace("-", "")): r["cash"] for r in actions}
    src = json.loads(gzip.decompress(FUNDS.read_bytes()))
    split = {
        (c, a["date"].replace("-", "")): float(a["ratio"].split(":")[1])
        for _, c, _ in SYMBOLS.values()
        for a in src["fhsp"].get(c, {}).get("splits", [])
    }
    f = {}
    with gzip.open(FUT, "rt") as g:
        for r in csv.DictReader(g):
            c, d = r.pop("code"), r.pop("day")
            assert d not in f.setdefault(c, {})
            f[c][d] = {k: float(v) for k, v in r.items()}
    with EX.open() as h:
        exp = {
            r["yymm"]: r["expiry"].replace("-", "")
            for r in csv.DictReader(h)
            if "1811" <= r["yymm"] <= "2611"
        }
    assert len(exp) == 97
    assert set(days) == {d for q in f.values() for d in q if d <= days[-1]}
    return sina, days, cash, split, f, exp, qc


def fee(p, m):
    return (
        float(
            (Decimal(str(p)) * m / 10000).quantize(
                Decimal(".01"), rounding=ROUND_HALF_UP
            )
        )
        + 0.4 * m
    )


def qty(index, m, etf):
    return round(index * 1000) * m // (round(etf * 1000) * 100) * 100


def discount(index, future):
    return round(future * 1000) * 1000 <= round(index * 1000) * 997


def changes(days, code, shares, cash, split):
    income = 0
    for d in days:
        income += shares * cash.get((code, d), 0.0)
        shares *= split.get((code, d), 1.0)
    return income, shares


def payoff(a, b, m, spots, etf, n, n1, income):
    futures = (b - a) * m
    ref = (spots[1] - spots[0]) * m
    old = n1 * etf[1] + income - n * etf[0]
    ff = fee(a, m) + fee(b, m)
    ef = 0.0008 * (n1 * etf[1] + n * etf[0])
    gross = futures - old
    return {
        "future": futures - ff,
        "hold": old,
        "carry": futures - ref,
        "tracking": ref - old,
        "ff": ff,
        "ef": ef,
        "net": gross - ff - ef,
        "double": gross - 2 * (ff + ef),
        "new": gross - ff + ef,
        "free": gross - ff,
        "cashGap": max(0, old - income + ef),
    }


def margin(path, entry, m):
    cash = CAP - fee(entry, m)
    prev = entry
    spare = CAP
    peak = CAP
    loss = 0
    for j, price in enumerate(path):
        cash += (price - prev) * m
        if j == len(path) - 1:
            cash -= fee(price, m)
        else:
            spare = min(spare, cash - price * m * 0.5)
        peak = max(peak, cash)
        loss = min(loss, cash - peak)
        prev = price
    return spare, loss, cash - CAP


def window(c, month, dates, market, cash, split, fut):
    idx, code, m = SYMBOLS[c]
    signal, buy, *_, end, expiry = dates
    q = fut[c + month]
    assert max(q) == expiry and len(dates) == 8
    spot = market[idx]
    etf = market[code]
    px = spot[signal][1]
    nominal = px * m
    ref = q[signal]["close"]
    n = qty(px, m, etf[signal][1])
    income, n1 = changes(dates[2:-1], code, n, cash, split)
    assert all(d in etf for d in dates[:-1])

    def blocked(d, prev):
        fq = q[d]
        base = (etf[prev][1] - cash.get((code, d), 0)) / split.get((code, d), 1)
        return (
            fq["volume"] <= 0
            or etf[d][4] <= 0
            or abs(fq["open"] / fq["pre_settle"] - 1) >= 0.095
            or abs(etf[d][0] / base - 1) >= 0.095
        )

    status = "ok"
    if q[signal]["volume"] < 100 or n * 100 > etf[signal][4] or 0.5 * ref * m > CAP:
        status = "screen"
    elif blocked(buy, signal):
        status = "entry"
    elif blocked(end, dates[-3]):
        status = "exit"

    def pair(fi, ei):
        return payoff(
            q[buy][fi],
            q[end][fi],
            m,
            (spot[buy][0], spot[end][0]),
            (etf[buy][ei], etf[end][ei]),
            n,
            n1,
            income,
        )

    r = pair("open", 0)
    path = [q[d]["settle"] for d in dates[1:-2]] + [q[end]["open"]]
    spare, draw, pl = margin(path, q[buy]["open"], m)
    assert abs(pl - r["future"]) < 1e-7
    a, b = [(spot[d][0] - q[d]["open"]) * m for d in (buy, end)]
    assert abs(a - b - r["carry"]) < 1e-6
    return dict(
        month=month,
        dates=dates,
        status=status,
        n=n,
        n1=n1,
        nominal=nominal,
        income=income,
        flagged=discount(px, ref),
        spare=spare,
        draw=draw,
        vols=[n / etf[buy][4], n1 / etf[end][4]],
        fvol=[q[d]["volume"] for d in (buy, end)],
        signal=(px - ref) * m,
        entry=a,
        left=b,
        close=pair("close", 1)["net"],
        futureClose=pair("close", 0)["net"],
        etfClose=pair("open", 1)["net"],
        **r,
    )


def holm(p):
    h = {}
    for k in sorted(p, key=p.get):
        h[k] = min(1, max([p[k] * (len(p) - len(h)), *h.values()]))
    return h


def stats(x):
    n = len(x)
    u = (x - x.mean()) / n
    se = math.sqrt(u @ u + 2 * sum((1 - i / 7) * (u[i:] @ u[:-i]) for i in range(1, 7)))
    starts = np.random.default_rng(278).integers(n, size=(19999, math.ceil(n / 7)))
    c = np.cumsum(np.r_[0.0, u, u[:7]])
    w = (n - 1) % 7 + 1
    z = (
        (c[starts[:, :-1] + 7] - c[starts[:, :-1]]).sum(1)
        + c[starts[:, -1] + w]
        - c[starts[:, -1]]
    )
    return {
        "t": x.mean() / se if se else 0,
        "p": (1 + int((z >= x.mean() - 1e-10).sum())) / 20000,
        "ci": np.quantile(z + x.mean(), [0.025, 0.975]).tolist(),
    }


def summarize(rows, rule):
    sel = [r for r in rows if rule == "A" or r["flagged"]]
    trades = [r for r in sel if r["status"] == "ok"]

    def bp(r, k):
        return 10000 * r[k] / r["nominal"]

    def vec(k):
        return np.array(
            [
                bp(r, k)
                if (rule == "A" or r["flagged"]) and r["status"] == "ok"
                else 0.0
                for r in rows
            ]
        )

    x = vec("net")
    cut = len(x) // 2
    modes = [
        "net",
        "double",
        "close",
        "futureClose",
        "etfClose",
        "future",
        "hold",
        "free",
        "new",
    ]
    attrs = ["signal", "entry", "left", "carry", "tracking", "ff", "ef", *modes]
    report = dict(
        months=len(x),
        signals=len(sel),
        n=len(trades),
        wins=int((x > 0).sum()),
        first=x[:cut].mean(),
        last=x[cut:].mean(),
        trim=np.sort(x)[:-3].mean(),
        bad=sum(r["status"] == "exit" for r in sel),
        breach=sum(r["spare"] < 0 for r in trades),
        total=sum(r["net"] for r in trades),
        active={k: mean(bp(r, k) for r in trades) for k in attrs} if trades else {},
        more1=sum(v > 0.01 for r in trades for v in r["vols"]),
        maxVol=max((max(r["vols"]) for r in trades), default=0),
        minFVol=min((min(r["fvol"]) for r in trades), default=None),
        worst=min((r["net"] for r in trades), default=None),
        minSpare=min((r["spare"] for r in trades), default=None),
        maxGap=max((r["cashGap"] for r in trades), default=0),
        maxDraw=min((r["draw"] for r in trades), default=None),
        **stats(x),
        **{k: vec(k).mean() for k in modes},
    )
    return report


def main():
    data, ds, cash, split, f, exp, qc = source()
    details = {}
    results = {}
    shifted = [d for d in exp.values() if date.fromisoformat(d).weekday() != 4]
    for c in SYMBOLS:
        rows = []
        for month, e in exp.items():
            if c == "IM" and month < "2208":
                continue
            i = ds.index(e)
            rows.append(window(c, month, ds[i - 7 : i + 1], data, cash, split, f))
        details[c] = rows
        for rule in "AB":
            results[c + rule] = summarize(rows, rule)
    adj = holm({k: r["p"] for k, r in results.items()})
    for k, r in results.items():
        r["holm"] = adj[k]
        r["watch"] = bool(
            r["n"] >= 36
            and r["net"] >= 5
            and r["t"] >= 3
            and adj[k] <= 0.05
            and min(r[i] for i in ["first", "last", "trim", "double", "close"]) > 0
            and not r["bad"]
            and not r["breach"]
        )
        print(
            k,
            r["signals"],
            r["n"],
            r["wins"],
            *[
                round(r[i], 3)
                for i in [
                    "net",
                    "t",
                    "holm",
                    "first",
                    "last",
                    "trim",
                    "double",
                    "close",
                    "new",
                    "future",
                ]
            ],
            r["watch"],
        )
    for name, obj in [
        ("months", details),
        ("results", {"qc": qc, "shifted": shifted, "results": results}),
    ]:
        (HERE / (name + ".json")).write_text(
            json.dumps(obj, allow_nan=False, indent=2) + "\n"
        )


if __name__ == "__main__":
    main()
