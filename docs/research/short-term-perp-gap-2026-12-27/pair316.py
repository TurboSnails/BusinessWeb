"""L-316. Two USDT perpetual venues. Public archives only, no exchange connection."""

import csv
import gzip
import io
import json
import math
from datetime import date, timedelta
from pathlib import Path

import numpy as np

HERE = Path(__file__).resolve().parent
BIN = HERE.parent / "short-term-funding-2026-12-27"
BY = HERE.parent / "short-term-bybit-2026-12-27"
START = date(2021, 8, 1)
END = date(2026, 12, 1)
N = (END - START).days
BASE = (START - date(1970, 1, 1)).days * 24
COINS = {"BTC": 0.001, "ETH": 0.01}
VENUES = ["Binance", "Bybit"]
SCENARIOS = {
    "base": (17, 17, 1),
    "double": (17, 17, 2),
    "late": (18, 18, 1),
    "bin_late": (18, 17, 1),
    "by_late": (17, 18, 1),
}
FEES = [0.00065, 0.00070]


def source(coin, venue):
    marks = {}
    rates = {}
    trades = {}

    def mark(ms, o, h):
        i = ms // 3600000 - BASE
        if 0 <= i < N * 24:
            assert ms % 3600000 == 0 and i not in marks and 0 < float(o) <= float(h)
            marks[i] = (float(o), float(h))

    if venue == 0:
        for part in json.loads((BIN / "repairs.json").read_text()):
            if coin + "USDT/" in part["url"]:
                for row in part["hours"]:
                    mark(*row)
    path = [BIN / "bars.csv.gz", BY / "tape.csv.gz"][venue]
    with gzip.open(path, "rt") as f:
        for c, k, ts, *fields in csv.reader(f):
            ms = int(ts)
            if c != coin or k == "spot":
                continue
            i = round(ms / 3600000) - BASE
            if not 0 <= i < 24 * N:
                continue
            if k == "mark":
                mark(ms, *fields[:2])
            elif k in ("fund", "rate"):
                if k == "rate":
                    assert float(fields[0]) == 8
                r = float(fields[1 if k == "rate" else 0]) * 1e8
                assert (
                    abs(r - round(r)) < 1e-5
                    and i % 8 == 0
                    and abs(ms - (i + BASE) * 3600000) < 60000
                    and i not in rates
                )
                rates[i] = round(r)
            elif k in ("perp", "linear") and ms % 3600000 == 0 and i % 24 in (17, 18):
                v, money = map(float, fields[-2:])
                assert i not in trades
                if v > 0:
                    p = money / v
                    if venue:
                        assert float(fields[2]) - 0.06 <= p <= float(fields[1]) + 0.06
                    trades[i] = (p, v)
    assert sorted(marks) == list(range(24 * N))
    assert sorted(rates) == list(range(0, 24 * N, 8))
    return {"marks": marks, "trades": trades, "rates": rates}


def signal(pair, i):
    a, b = [sum(x["rates"][i * 24 + h] for h in (0, 8, 16)) for x in pair]
    gap = a - b
    ref = max(x["marks"][i * 24 + 16][0] for x in pair)
    return gap, ref


def active(gap):
    return abs(gap) * 10 > 270000


def leg(x, i, h, k, direction, cost, exit_hour):
    start = i * 24 + h
    end = (i + 10) * 24 + exit_hour
    if start not in x["trades"] or end not in x["trades"]:
        return None
    p, v = x["trades"][start]
    q, w = x["trades"][end]
    payments = [
        -direction * x["rates"][j] * x["marks"][j][0] / 1e8
        for j in range((i + 1) * 24, (i + 11) * 24, 8)
    ]
    fee = FEES[k] * cost
    return {
        "p": p,
        "q": q,
        "volume": min(v, w),
        "start": start,
        "end": end,
        "side": direction,
        "rate": fee,
        "funding": sum(payments),
        "bad": sum(min(0, a) for a in payments),
        "price": direction * (q - p),
        "cost": (p + q) * fee,
    }


def fill(pair, i, gap, mode, delay=False):
    h, b, c = SCENARIOS[mode]
    direction = -1 if gap > 0 else 1
    shift = (
        delay
        and h == b == 17
        and any((i + 10) * 24 + 17 not in x["trades"] for x in pair)
    )
    legs = [
        leg(
            x, i, time, k, direction if k == 0 else -direction, c, 18 if shift else time
        )
        for k, (x, time) in enumerate(zip(pair, [h, b]))
    ]
    return legs if all(legs) else None


def pnl(legs, ratio):
    fund, change, cost = [
        sum(x[k] for x in legs) * ratio for k in ["funding", "price", "cost"]
    ]
    return {"fund": fund, "price": change, "cost": cost, "net": fund + change - cost}


def margin(x, trade, qty, cash):
    hi = max(
        trade["p"],
        trade["q"],
        max(x["marks"][h][1] for h in range(trade["start"], trade["end"] + 1)),
    )
    adverse = trade["p"] if trade["side"] > 0 else hi - trade["p"]
    floor = cash + qty * (trade["bad"] - adverse - trade["rate"] * (trade["p"] + hi))
    return floor / (qty * hi)


def dt(i):
    return str(START + timedelta(days=i))


def run(coin, pair, mode):
    events = []
    orders = []
    gaps = []
    peak, total = 10000.0, 10000.0
    draw = 0
    balances = [5000.0, 5000.0]
    ready = 0
    for i in range(N - 10):
        gap, ref = signal(pair, i)
        if not gap:
            continue
        on = active(gap)
        legs = fill(pair, i, gap, mode)
        if legs:
            events.append(
                dict(
                    day=dt(i),
                    month=(START + timedelta(days=i)).year * 12
                    + (START + timedelta(days=i)).month
                    - 2021 * 12
                    - 8,
                    mode=mode,
                    coin=coin,
                    active=on,
                    spread=gap / 10000,
                    forecast=0.3 * 10 * abs(gap) / 10000,
                    **pnl(legs, 3000 / ref),
                )
            )
        else:
            gaps.append(
                {
                    "day": dt(i),
                    "active": on,
                    "entry": any(
                        i * 24 + h not in x["trades"]
                        for x, h in zip(pair, SCENARIOS[mode][:2])
                    ),
                }
            )
        if i < ready or not on or mode not in ("base", "double", "late"):
            continue
        if not legs:
            if gaps[-1]["entry"]:
                continue
            legs = fill(pair, i, gap, mode, delay=True)
            if not legs:
                raise ValueError(f"Unresolved exit {coin} {i}")
        step = COINS[coin]
        q = math.floor(0.60 * min(balances) / ref / step) * step
        assert q > 0
        before = total
        safety = min(margin(x, r, q, cash) for x, r, cash in zip(pair, legs, balances))
        for k, r in enumerate(legs):
            balances[k] += q * (r["funding"] + r["price"] - r["cost"])
        total = sum(balances)
        draw = min(draw, total / peak - 1)
        peak = max(total, peak)
        detail = pnl(legs, q)
        assert abs(detail["net"] - (total - before)) < 1e-8
        orders.append(
            dict(
                day=dt(i),
                exit=dt(i + 10),
                coin=coin,
                mode=mode,
                qty=q,
                short=VENUES[0 if gap > 0 else 1],
                spread=gap / 10000,
                bin_open=legs[0]["p"],
                bin_close=legs[0]["q"],
                by_open=legs[1]["p"],
                by_close=legs[1]["q"],
                bin_cash=balances[0],
                by_cash=balances[1],
                total=total,
                safety=safety,
                participation=max(q / x["volume"] for x in legs),
                delayed=any(x["end"] - x["start"] != 240 for x in legs),
                **detail,
            )
        )
        ready = i + 11
    account = None
    if orders:
        account = dict(
            n=len(orders),
            pnl=total - 10000,
            by_venue=balances,
            draw=draw,
            floor=min(r["safety"] for r in orders),
            volume=max(r["participation"] for r in orders),
            delayed=sum(r["delayed"] for r in orders),
            win=sum(r["net"] > 0 for r in orders),
            trimmed=total
            - 10000
            - sum(sorted([max(0, r["net"]) for r in orders], reverse=True)[:5]),
            opportunity=total - 10000 - 400 * N / 365,
            **{k: sum(r[k] for r in orders) for k in ["price", "fund", "cost"]},
        )
    return events, orders, {"missing": gaps, "account": account}


def blocks():
    starts = np.random.default_rng(316).integers(0, 64, size=(19999, 10))
    return ((starts[:, :, None] + np.arange(7)) % 64).reshape(-1, 70)[:, :64]


def component(rows, index):
    months = [r["month"] for r in rows]
    x = np.array([r["net"] for r in rows])
    mu = x.mean()
    error = np.bincount(months, weights=x - mu, minlength=64)
    count = np.bincount(months, minlength=64)[index].sum(axis=1)
    return mu, error / len(x), error[index].sum(axis=1) / np.where(count, count, np.nan)


def stats(mu, e, sim):
    variance = e @ e + 2 * sum(
        (1 - lag / 7) * (e[:-lag] @ e[lag:]) for lag in range(1, 7)
    )
    return {
        "mean": mu,
        "t": mu / np.sqrt(variance),
        "ci": (mu - np.nanquantile(sim, [0.975, 0.025])).tolist(),
        "p": float((1 + (~(sim < mu)).sum()) / (len(sim) + 1)),
        "empty": int(np.isnan(sim).sum()),
    }


def split(events):
    return [[r for r in events if r["active"] == s] for s in (True, False)]


def report(events):
    yes, no = split(events)

    def mean(key):
        return float(np.mean([r[key] for r in yes])) if yes else None

    net = mean("net")
    control = float(np.mean([r["net"] for r in no])) if no else None
    return dict(
        n=len(yes),
        control_n=len(no),
        net=net,
        control=control,
        edge=None if net is None or control is None else net - control,
        positive=sum(r["net"] > 0 for r in yes),
        **{k: mean(k) for k in ["price", "cost", "fund", "forecast"]},
    )


def analyze(base, index):
    yes, no = split(base)
    m, x, a = component(yes, index)
    n, y, b = component(no, index)
    first = stats(m, x, a)
    delta = stats(m - n, x - y, a - b)
    periods = {}
    for y in ["2021", "2022", "2023", "2024", "2025", "2026"]:
        periods[y] = report([r for r in base if r["day"].startswith(y)])
    grouped = {}
    for name, func in [
        ("first", lambda r: r["day"] < "2024"),
        ("second", lambda r: r["day"] >= "2024"),
        ("shortBin", lambda r: r["spread"] > 0),
        ("shortBy", lambda r: r["spread"] < 0),
    ]:
        grouped[name] = report(list(filter(func, base)))
    trim = report(sorted(yes, key=lambda r: r["net"], reverse=True)[5:] + no)
    drop = {y: report([r for r in base if not r["day"].startswith(y)]) for y in periods}
    return {
        "net": first,
        "edge": delta,
        "p": max(first["p"], delta["p"]),
        "years": periods,
        "groups": grouped,
        "trim": trim,
        "drop": drop,
    }


def classify(result):
    floor = 0
    for j, r in enumerate(sorted(result.values(), key=lambda r: r["p"])):
        floor = min(1, max(floor, (len(result) - j) * r["p"]))
        r["holm"] = floor
        periods = [r["groups"][k] for k in ["first", "second"]]
        alt = [
            *periods,
            r["trim"],
            *r["drop"].values(),
            *(s["events"] for k, s in r["runs"].items() if k != "base"),
        ]
        accts = [r["runs"][k]["account"] for k in ["base", "late", "double"]]
        r["gates"] = {
            "sample": r["runs"]["base"]["events"]["n"] >= 100
            and all(e["n"] >= 25 for e in periods),
            "magnitude": all(
                r[k]["mean"] >= 5 and r[k]["t"] >= 3 for k in ["net", "edge"]
            ),
            "corrected": floor <= 0.05,
            "stress": all(
                e[k] is not None and e[k] > 0 for e in alt for k in ["net", "edge"]
            ),
            "accounts": all(
                bool(a)
                and a["n"] >= 25
                and a["pnl"] > 0
                and a["floor"] >= 0.05
                and a["volume"] <= 0.01
                and not a["delayed"]
                for a in accts
            ),
            "trim": bool(accts[0]) and accts[0]["trimmed"] > 0,
        }
        r["watch"] = all(r["gates"].values())


def save(rows, file):
    buf = io.StringIO()
    out = csv.DictWriter(buf, fieldnames=list(rows[0]), lineterminator="\n")
    out.writeheader()
    out.writerows(rows)
    (HERE / file).write_bytes(gzip.compress(buf.getvalue().encode(), mtime=0))


def main():
    events = []
    orders = []
    result = {}
    idx = blocks()
    for coin in COINS:
        pair = [source(coin, k) for k in range(2)]
        runs = {}
        for mode in SCENARIOS:
            a, b, d = run(coin, pair, mode)
            events.extend(a)
            orders.extend(b)
            runs[mode] = dict(events=report(a), **d)
            if mode == "base":
                result[coin] = analyze(a, idx)
        result[coin]["runs"] = runs
        result[coin]["ties"] = sum(signal(pair, i)[0] == 0 for i in range(N - 10))
    classify(result)
    save(events, "events.csv.gz")
    save(orders, "orders.csv.gz")
    (HERE / "results.json").write_text(
        json.dumps(result, indent=2, allow_nan=False, default=lambda x: x.item()) + "\n"
    )


if __name__ == "__main__":
    main()
