"""Five predeclared Southbound interruption windows in TraHK (HKD)."""

import csv
import itertools
import json
import math
import sys
from collections import defaultdict
from datetime import date
from statistics import mean, median

from calendar257 import HERE, write

sys.path.insert(0, str(HERE.parent / "short-term-hk-2026-12-25"))
import l165 as hk

CUT = "2023-04-24"
FEE = 0.001


def flows():
    sums = defaultdict(lambda: [0.0, 0.0])
    joint = []
    for code in ["002", "004"]:
        inp = hk.load(f"em-south-deal-{code}.json")
        valid, _ = hk.channel(inp, code)
        joint.append(set(valid))
        for row in inp:
            d = row["TRADE_DATE"][:10]
            if d in valid:
                sums[d][0] += row["BUY_AMT"] + row["SELL_AMT"]
                sums[d][1] += row["NET_DEAL_AMT"]
    assert not any(d >= "2017" for d in joint[0] ^ joint[1])
    return {
        d: (sums[d][0], sums[d][1] / sums[d][0])
        for d in sorted(set.intersection(*joint))
    }


def market():
    with (HERE / "calendar.csv").open() as f:
        cal = [r for r in csv.DictReader(f) if r["status"] == "active"]
    raw, adj = hk.closes(0), hk.closes(2)
    opens = {}
    for line in hk.load("prices/em-2800-fqt0.json")["klines"]:
        d, o, c, high, low, vol, _ = line.split(",")
        if "2017" <= d <= hk.END:
            assert (
                0
                < float(low)
                <= min(float(o), float(c))
                <= max(float(o), float(c))
                <= float(high)
                and float(vol) > 0
            )
            opens[d] = float(o)
    assert set(opens) == {d for d in raw if d >= "2017"}
    ds = sorted(opens)
    prev = max(d for d in raw if d < ds[0])
    dividends = {}
    result = []
    for d in ds:
        div = round(adj[d] - raw[d] - adj[prev] + raw[prev], 6)
        if div:
            dividends[d] = div
        hit = [r for r in cal if r["start"] <= d <= r["end"]]
        assert len(hit) <= 1
        result.append(
            {
                "day": d,
                "weekday": date.fromisoformat(d).weekday(),
                "open": opens[d],
                "close": raw[d],
                "div": div,
                "holiday": hit[0]["holiday"] if hit else "",
                "notice": hit[0]["published"] if hit else "",
            }
        )
        prev = d
    assert dividends == {"2017-04-27": 0.15, **hk.OFFICIAL}
    return result


def episodes(m, fl):
    ds = list(fl)
    out = []
    for i, x in enumerate(m):
        if not x["holiday"] or m[i - 1]["holiday"]:
            continue
        r = i + 1
        while m[r]["holiday"]:
            r += 1
        p = i - 1
        last = r - 1
        assert all(
            a["notice"] < m[p]["day"]
            or (
                a["day"].startswith("2020-01")
                and a["notice"] == "2020-01-27"
                and m[last]["day"] > a["notice"]
            )
            for a in m[i:r]
        )
        d = m[r]["day"]
        k = ds.index(d)
        assert k >= 20 and ds[k - 1] == m[p]["day"]
        prior = [fl[a] for a in ds[k - 20 : k]]
        out.append(
            {
                "p": p,
                "f": i,
                "last": last,
                "r": r,
                "P": m[p]["day"],
                "F": x["day"],
                "L": m[last]["day"],
                "R": d,
                "days": r - i,
                "holiday": "/".join(dict.fromkeys(a["holiday"] for a in m[i:r])),
                "activity": fl[d][0] / mean(z[0] for z in prior),
                "imbalance": fl[d][1],
                "imbalance_change": fl[d][1] - mean(z[1] for z in prior),
                "overnight": (m[r]["open"] + m[r]["div"]) / m[last]["close"] - 1,
                "intraday": m[r]["close"] / m[r]["open"] - 1,
            }
        )
    return out


def windows(e):
    r = e["r"]
    return {
        "A": (e["f"], e["last"], "open"),
        "B": (e["last"], r, "close"),
        "C": (r, r, "open"),
        "D": (r, r + 3, "close"),
        "E": (e["p"], r, "close"),
    }


def gross(m, i, j, side):
    return (
        math.prod(
            [m[i]["close"] / m[i][side]]
            + [
                (m[t]["close"] + m[t]["div"]) / m[t - 1]["close"]
                for t in range(i + 1, j + 1)
            ]
        )
        - 1
    )


def trade(m, blocked, i, j, side):
    span = j - i
    broad = []
    matched = []
    for k in range(len(m) - span):
        if m[i]["day"][:4] != m[k]["day"][:4] or any(blocked[k : k + span + 1]):
            continue
        val = gross(m, k, k + span, side)
        broad.append(val)
        if m[i]["weekday"] == m[k]["weekday"]:
            matched.append(val)
    raw = gross(m, i, j, side)
    net = hk.after_fee(raw, FEE)
    double = hk.after_fee(raw, 2 * FEE)
    return {
        "buy": m[i]["day"],
        "sell": m[j]["day"],
        "side": side,
        "span": span,
        "gross": raw,
        "net": net,
        "double": double,
        "n_match": len(matched),
        "n_year": len(broad),
        "control": mean(matched),
        "year_control": mean(broad),
        "diff": net - mean(matched),
        "diff_year": net - mean(broad),
        "diff_double": double - mean(matched),
    }


def account(m, trades, fee):
    cash = 1.0
    units = 0.0
    end = -1
    skipped = 0
    curve = []
    peak = 1.0
    dd = 0.0
    by_day = {r["buy"]: r for r in trades}
    assert len(by_day) == len(trades)
    for i, q in enumerate(m):
        if units and q["div"]:
            units *= 1 + q["div"] / q["close"]
        if q["day"] in by_day:
            if units:
                skipped += 1
            else:
                row = by_day[q["day"]]
                units = cash / (q[row["side"]] * (1 + fee))
                cash = 0.0
                end = i + row["span"]
        if i == end:
            cash = units * q["close"] * (1 - fee)
            units = 0.0
        nav = cash + units * q["close"]
        peak = max(peak, nav)
        dd = min(dd, nav / peak - 1)
        curve.append(nav)
    assert units == 0
    years = (
        date.fromisoformat(m[-1]["day"]) - date.fromisoformat(m[0]["day"])
    ).days / 365.25
    return {
        "final": cash,
        "cagr": cash ** (1 / years) - 1,
        "mdd": dd,
        "skipped": skipped,
    }, curve


def inference(group):
    n = len(group)
    mu = mean(r["diff"] for r in group)
    totals = defaultdict(list)
    for r in group:
        totals[r["buy"][:4]].append(r["diff"])
    g = len(totals)
    z = [sum(x) for x in totals.values()]
    se = (
        math.sqrt(
            g / (g - 1) * sum((sum(x) - mu * len(x)) ** 2 for x in totals.values())
        )
        / n
    )
    hits = sum(
        sum(a * b for a, b in zip(sign, z, strict=True)) >= sum(z) - 1e-13
        for sign in itertools.product([-1, 1], repeat=g)
    )
    return {
        "years": g,
        "t": mu / se,
        "p": hits / 2**g,
        "annual_sum": dict(zip(totals, z, strict=True)),
    }


def holm(stats):
    running = 0.0
    for k, name in enumerate(sorted(stats, key=lambda x: stats[x]["p"])):
        running = max(running, (len(stats) - k) * stats[name]["p"])
        stats[name]["holm"] = min(1.0, running)


def summarize(rows):
    a = {
        k: mean(x[k] for x in rows)
        for k in (
            "gross",
            "net",
            "double",
            "control",
            "year_control",
            "diff",
            "diff_year",
            "diff_double",
            "lag_net",
            "lag_diff",
        )
    }
    return dict(
        **a,
        n=len(rows),
        wins=sum(x["net"] > 0 for x in rows),
        min_controls=min(x["n_match"] for x in rows),
        early=mean(x["diff"] for x in rows if x["R"] < CUT),
        late=mean(x["diff"] for x in rows if x["R"] >= CUT),
        drop3=mean(sorted(x["diff"] for x in rows)[:-3]),
        **inference(rows),
    )


def keep(a):
    return (
        a["n"] >= 40
        and a["t"] >= 3
        and a["holm"] <= 0.05
        and all(
            a[k] > 0
            for k in (
                "net",
                "diff",
                "diff_year",
                "early",
                "late",
                "drop3",
                "diff_double",
                "lag_diff",
            )
        )
    )


def main():
    m = market()
    fl = flows()
    assert {x["day"] for x in m if not x["holiday"]} == {d for d in fl if d >= "2017"}
    es = episodes(m, fl)
    assert len(es) == 46 and sum(e["days"] for e in es) == 163
    blocked = [False] * len(m)
    for e in es:
        for j in range(e["p"], e["r"] + 4):
            blocked[j] = True
    events = []
    stats = {}
    nav = [dict(**x, blocked=b) for x, b in zip(m, blocked, strict=True)]
    for name in "ABCDE":
        batch = []
        for e in es:
            i, j, side = windows(e)[name]
            hit = trade(m, blocked, i, j, side)
            lag = trade(m, blocked, i + 1, j + 1, side)
            batch.append(
                dict(
                    rule=name,
                    R=e["R"],
                    **hit,
                    lag_buy=lag["buy"],
                    lag_sell=lag["sell"],
                    lag_net=lag["net"],
                    lag_diff=lag["diff"],
                )
            )
        stats[name] = summarize(batch)
        stats[name]["account"], curve = account(m, batch, FEE)
        for x, v in zip(nav, curve, strict=True):
            x[name] = v
        events.extend(batch)
    holm(stats)
    for a in stats.values():
        a["watch"] = keep(a)
    activity = {}
    for key, group in [
        ("all", es),
        ("early", [e for e in es if e["R"] < CUT]),
        ("late", [e for e in es if e["R"] >= CUT]),
    ]:
        activity[key] = dict(
            n=len(group),
            **{
                k: {
                    "mean": mean(x[k] for x in group),
                    "median": median(x[k] for x in group),
                    "above": sum(x[k] > (1 if k == "activity" else 0) for x in group),
                }
                for k in (
                    "activity",
                    "imbalance",
                    "imbalance_change",
                    "overnight",
                    "intraday",
                )
            },
        )
    write("episodes.csv", es)
    write("orders.csv", events)
    write("daily.csv", nav)
    (HERE / "results.json").write_text(
        json.dumps(
            {"stats": stats, "flow": activity},
            ensure_ascii=False,
            allow_nan=False,
            indent=2,
        )
        + "\n"
    )
    for k, x in stats.items():
        print(
            k,
            *[
                round(x[f] * 100, 4)
                for f in (
                    "net",
                    "diff",
                    "diff_year",
                    "early",
                    "late",
                    "drop3",
                    "diff_double",
                    "lag_diff",
                )
            ],
            x["t"],
            x["holm"],
            x["account"],
        )
    print(activity["all"])


if __name__ == "__main__":
    main()
