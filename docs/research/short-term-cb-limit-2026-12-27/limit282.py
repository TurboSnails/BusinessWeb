"""Lagged CB premium changes on limit-up days. No stocks from the holdout."""

import sys
from collections import Counter, defaultdict
from pathlib import Path

import numpy as np
import pandas as pd

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
L209 = HERE.parent / "short-term-cb-decisions-2026-12-25"
sys.path.insert(0, str(L209))
from events209 import DS, IX, eligible, m, market, write

STOP = "2023-11-01"
DAYS = [d for d in DS if "2018-02-01" <= d <= "2023-09-28"]
NAV = [d for d in DS if DAYS[0] <= d < STOP]
STOCK = ROOT / "research-py/factor-data/cn/prices.parquet"
COST = 0.0015
RULES = [s + h for s in "AEL" for h in "CO"]


def stocks(codes):
    cols = [
        "code",
        "date",
        "open",
        "high",
        "low",
        "close",
        "ref_close",
        "volume",
        "limit_up",
        "limit_up_oneword",
        "limit_ratio",
        "no_limit_inferred",
        "is_suspended",
        "is_st",
    ]
    df = pd.read_parquet(
        STOCK,
        filters=[
            ("code", "in", codes),
            ("date", ">=", pd.Timestamp("2018-01-01")),
            ("date", "<", pd.Timestamp(STOP)),
        ],
        columns=cols,
    )
    assert (
        df.date.max() < pd.Timestamp(STOP) and not df.duplicated(["code", "date"]).any()
    )
    df = df.loc[
        (~df.is_suspended)
        & (df.volume > 0)
        & (df.open > 0)
        & (df.close > 0)
        & (df.ref_close > 0)
    ].copy()
    df["d"] = df.date.dt.strftime("%Y-%m-%d")
    return {(t.code, t.d): t for t in df.itertuples(index=False)}


def premium(em, k, d):
    c, p = em[k][d]
    return round(c * 10000 / p)


def match(features, targets, stocks):
    keys = sorted(features)
    ranks = pd.DataFrame([features[k] for k in keys]).rank().to_numpy()
    out = {}
    for k in targets:
        delta = np.square(ranks - ranks[keys.index(k)]).sum(axis=1)
        choices = [
            (v, j)
            for v, j in zip(delta, keys, strict=True)
            if j not in targets and stocks[j] != stocks[k]
        ]
        out[k] = [j for v, j in sorted(choices)[:5]] if len(choices) >= 5 else []
    return out


def select(info, q, em, stk):
    names = {
        k: r["stock"]
        for k, r in sorted(info.items())
        if r["listed"] <= DAYS[-1] and k.startswith(("11", "12"))
    }
    audit = Counter()
    events = []
    for day in DAYS:
        i = IX[day]
        b, s = DS[i - 2 : i]
        pools = defaultdict(dict)
        targets = defaultdict(dict)
        for k, c in names.items():
            if not eligible(k, i, info, q, em):
                continue
            audit["eligible"] += 1
            if not m.good(q, em, k, b):
                continue
            a, z = stk.get((c, b)), stk.get((c, s))
            if (
                not a
                or not z
                or z.is_st
                or a.is_st
                or z.no_limit_inferred
                or pd.isna(z.limit_ratio)
                or pd.isna(z.limit_up)
            ):
                continue
            p0 = premium(em, k, b)
            p1 = premium(em, k, s)
            trend = q[k][b][1] / q[k][DS[i - 21]][1] - 1
            feat = [em[k][b][1], p0, info[k]["size"], trend]
            pools[k[:2]][k] = feat
            audit["pool"] += 1
            if not z.limit_up:
                continue
            expected = (
                round(z.ref_close * 100) * round(100 + 100 * z.limit_ratio) + 50
            ) // 100
            targets[k[:2]][k] = {
                "day": day,
                "signal": s,
                "code": k,
                "stock": c,
                "size": info[k]["size"],
                "group": "E" if p1 > p0 else "L",
                "stock_base": a.close,
                "stock_signal": z.close,
                "stock_ret": z.close / z.ref_close - 1,
                "stock_ref": z.ref_close,
                "limit": z.limit_ratio,
                "consistent": expected == round(z.close * 100),
                "one": bool(z.limit_up_oneword),
                "repeat": bool(a.limit_up) if not pd.isna(a.limit_up) else False,
                "width": (z.high - z.low) / z.ref_close,
                "logvol": np.log(z.volume / a.volume),
                "parity": feat[0],
                "prev_premium": p0 - 10000,
                "premium": p1 - 10000,
                "change": np.log(p1 / p0),
                "trend": trend,
                "prior": q[k][b][1],
                "price": q[k][s][1],
                "cb_ret": q[k][s][1] / q[k][b][1] - 1,
            }
        for v, items in targets.items():
            peers = match(pools[v], items, names)
            for k, row in items.items():
                events.append(row | {"peers": peers[k]})
    return events, dict(audit)


def returns(ratio, cost=COST):
    return ratio * (1 - cost) / (1 + cost) - 1


def trade(q, i, h, wait=0, free=False):
    s = DS[i - 1]
    entry = DS[i + wait]
    ref = q[s][1]
    cap = m.mill(ref) * 105 // 100
    if wait and DS[i] in q:
        ref = q[DS[i]][1]
    if entry >= m.CHANGE:
        cap = min(cap, m.bound(ref, True))
    out = {
        "entry": entry,
        "cap": cap / 1000,
        "gross": 0.0,
        "net": 0.0,
        "double": 0.0,
        "status": "missing",
    }
    if entry not in q:
        return out
    o, cl, vol = q[entry]
    if (not free and m.mill(o) > cap) or (
        entry >= m.CHANGE and m.mill(o) >= m.bound(ref, True)
    ):
        return out | {"status": "limit"}
    j0 = i + wait + int(h == "O")
    if h == "O":
        ref = cl
    for j in range(j0, j0 + 11):
        d = DS[j]
        assert d < STOP
        if d not in q:
            continue
        px = q[d][int(h == "C")]
        if d < m.CHANGE or m.mill(px) > m.bound(ref, False):
            break
        ref = q[d][1]
    else:
        px = 0.0
    return out | {
        "status": "filled",
        "buy": o,
        "exit": d,
        "sell": px,
        "delay": j - j0,
        "gross": px / o - 1,
        "net": returns(px / o),
        "double": returns(px / o, 2 * COST),
        "buyvol": vol,
        "sellvol": q[d][2] if px else 0,
    }


def simulate(events, q, stk):
    rows = []
    for e in events:
        i = IX[e["day"]]
        d = e["day"]
        k = e["code"]
        c = e["stock"]
        h = stk.get((c, d))
        z = q[k].get(d)
        row = e | {
            "equity_gap": h.open / h.ref_close - 1 if h else None,
            "equity_day": h.close / h.open - 1 if h else None,
            "cb_gap": z[0] / e["price"] - 1 if z else None,
            "cb_day": z[1] / z[0] - 1 if z else None,
            "cb_next": q[k][DS[i + 1]][0] / z[0] - 1
            if z and DS[i + 1] in q[k]
            else None,
        }
        for leg in "CO":
            r = row | {"leg": leg, "peers": ",".join(e["peers"])}
            for name, wait, free in [
                ("main", 0, False),
                ("later", 1, False),
                ("free", 0, True),
            ]:
                x = trade(q[k], i, leg, wait, free)
                peers = [trade(q[j], i, leg, wait, free)["gross"] for j in e["peers"]]
                control = np.mean(peers) if peers else np.nan
                r[name] = x["net"]
                r[name + "_peer"] = control
                r[name + "_diff"] = x["net"] - control
                if name == "main":
                    r.update(x)
                    r["double_diff"] = x["double"] - control
                else:
                    r[name + "_status"] = x["status"]
            rows.append(r)
    return pd.DataFrame(rows)


def account(f, q):
    cash = 1e6
    positions = {}
    orders = []
    nav = []
    skip = Counter()
    signals = {
        d: list(g.sort_values(["size", "code"], ascending=[False, True]).itertuples())
        for d, g in f.groupby("day")
    }
    for d in NAV:
        slots = int(cash // 100000)
        for t in signals.get(d, []):
            if t.code in positions:
                skip["held"] += 1
                continue
            if not slots:
                skip["budget"] += 1
                continue
            slots -= 1
            if t.status != "filled":
                skip[t.status] += 1
                continue
            qty = int(100000 / (t.cap * 10 * (1 + COST))) * 10
            cost = qty * t.buy * (1 + COST)
            assert 0 < cost <= 100000
            cash -= cost
            positions[t.code] = (t, qty, t.buy)
            orders.append(
                {
                    "code": t.code,
                    "day": d,
                    "exit": t.exit,
                    "qty": qty,
                    "buy": t.buy,
                    "sell": t.sell,
                    "cost": cost,
                    "profit": qty * t.sell * (1 - COST) - cost,
                    "buyvol": t.buyvol,
                    "sellvol": t.sellvol,
                }
            )
        assert cash >= 0
        equity = 0.0
        for k, (t, qty, mark) in list(positions.items()):
            if d == t.exit:
                cash += qty * t.sell * (1 - COST)
                del positions[k]
            else:
                if d in q[k]:
                    mark = q[k][d][1]
                positions[k] = (t, qty, mark)
                equity += mark * qty
        nav.append(cash + equity)
    assert not positions and abs(cash - 1e6 - sum(t["profit"] for t in orders)) < 1e-5
    years = ((pd.Timestamp(NAV[-1]) - pd.Timestamp(NAV[0])).days + 1) / 365.25
    values = np.array([1e6, *nav])
    return {
        "n": len(orders),
        "skips": dict(skip),
        "profit": cash - 1e6,
        "cagr": (cash / 1e6) ** (1 / years) - 1,
        "dd": float(np.min(values / np.maximum.accumulate(values)) - 1),
    }, {"orders": orders, "nav": nav}


def saveframe(df, name):
    df.to_csv(HERE / name, index=False, compression={"method": "gzip", "mtime": 0})


def run():
    info, q, em, _ = market()
    codes = sorted({x["stock"] for x in info.values() if x["listed"] <= DAYS[-1]})
    stk = stocks(codes)
    events, audit = select(info, q, em, stk)
    f = simulate(events, q, stk)
    print(
        audit,
        len(events),
        f.groupby(["leg", "group", "status"]).size(),
        f.consistent.mean(),
    )
    saveframe(f, "events.csv.gz")
    paths = {}
    summary = {}
    for rule in RULES:
        rows = f[(f.leg == rule[1]) & ((rule[0] == "A") | (f.group == rule[0]))]
        summary[rule], paths[rule] = account(rows, q)
        print(rule, summary[rule])
    write(HERE / "accounts.json.gz", {"days": NAV, "paths": paths})
    write(
        HERE / "selection.json",
        {"counts": audit, "events": len(events), "accounts": summary},
    )


if __name__ == "__main__":
    run()
