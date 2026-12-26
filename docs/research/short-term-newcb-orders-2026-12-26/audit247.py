"""Parallel execution clocks for pre-open orders and their preselected controls."""

from collections import Counter, defaultdict
from statistics import mean

import numpy as np
import pandas as pd

from prepare247 import HERE, calendars, daily, f, m

# isort: split
from account196 import run
from replay199 import labels, valid

MODES = ("open", "rest", "hour")
DS = calendars()["later"]
IX = {d: i for i, d in enumerate(DS)}


def check(rows, k, day):
    tags = labels(60)
    vals = [x for x in rows if x[0] in tags]
    if [x[0] for x in vals] != tags or not all(map(valid, vals)):
        return "bars"
    o, _c, v = day
    if abs(m.mill(vals[0][1]) - m.mill(o)) > 1:
        return "open"
    if (
        abs(sum(x[-1] for x in rows) * (10 if k.startswith("11") else 1) / v - 1)
        > 0.0500000001
    ):
        return "volume"
    return {"low": min(m.mill(x[3]) for x in vals), "hour": m.mill(vals[1][1])}


def buy(mode, op, cap, ref, bars):
    up = m.bound(ref / 1000, True)
    if mode == "hour":
        if isinstance(bars, str):
            return None
        op = bars["hour"]
    if op <= cap and op < up:
        return op
    if mode == "rest":
        if isinstance(bars, str):
            return None
        if bars["low"] < cap:
            return cap
    return 0


def simulate(mode, g, r, q, get):
    i = IX[g["entry"]]
    d = DS[i]
    op = m.mill(q[d][0]) if d in q else 0
    entry = buy(mode, op, r["cap"], r["ref"], get(d)) if op else 0
    if entry is None:
        return None
    if not entry:
        return {}
    marks = []
    ref = r["ref"] / 1000
    for j in range(i, i + 21):
        d = DS[j]
        if d in q:
            first, c, _v = q[d]
            if j >= i + 10:
                if mode == "hour":
                    bar = get(d)
                    if isinstance(bar, str):
                        return None
                    first = bar["hour"] / 1000
                if m.mill(first) > m.bound(ref, False):
                    return {
                        "buy": entry / 1000,
                        "cap": r["cap"] / 1000,
                        "sell": first,
                        "end": d,
                        "marks": marks,
                    }
            ref = c
        marks.append(ref)
    return {
        "buy": entry / 1000,
        "cap": r["cap"] / 1000,
        "sell": 0,
        "end": DS[i + 20],
        "marks": marks[:-1],
    }


def evaluate():
    groups = m.read(HERE / "orders.json")
    allq = daily()
    bars = m.read(HERE / "bars.json.gz")
    checks = {}
    need = defaultdict(set)
    detail = []
    for g in groups:
        for pos, r in enumerate(g["legs"]):
            k = r["code"]
            q = allq[k]

            def get(d, k=k, q=q):
                if d not in bars[k]["days"]:
                    need[k].add(d)
                    return "missing"
                if (k, d) not in checks:
                    checks[k, d] = check(bars[k]["days"][d], k, q[d])
                return checks[k, d]

            x = {mode: simulate(mode, g, r, q, get) for mode in MODES}
            r.update(x)
            b = get(g["entry"]) if g["entry"] in q else "no daily"
            rec = {
                "date": g["date"],
                "entry": g["entry"],
                "new": g["code"],
                "leg": pos,
                "code": k,
                "cap": r["cap"] / 1000,
                "opening": q.get(g["entry"], [None])[0],
                "low": b["low"] / 1000 if isinstance(b, dict) else "",
                "hour": b["hour"] / 1000 if isinstance(b, dict) else "",
            }
            for mode, v in x.items():
                rec[mode + "_status"] = (
                    "missing" if v is None else "filled" if v else "skip"
                )
                for fld in ["buy", "end", "sell"]:
                    rec[mode + "_" + fld] = (v or {}).get(fld, "")
            detail.append(rec)
    if need:
        from prepare247 import download

        download(need)
        return evaluate()
    pd.DataFrame(detail).to_csv(HERE / "legs.csv", index=False)
    bad = [
        {"code": k, "day": d, "reason": v}
        for (k, d), v in checks.items()
        if isinstance(v, str)
    ]
    print("checks", len(checks), "bad", len(bad), Counter(r["reason"] for r in bad))
    m.write(HERE / "checks.json", {"checked": len(checks), "bad": bad})
    return groups


def complete(r):
    return all(r[a] is not None for a in MODES)


def resolved(r, mode):
    return r[mode] if r[mode] is not None else r["open"]


def value(x, bps):
    return x["sell"] * (10000 - bps) / (x["buy"] * (10000 + bps)) - 1 if x else 0.0


def results(groups, bps):
    out = {}
    lines = []
    flows = []
    base = m.read(f.AUDIT / "book.json.gz")["later"][str(bps)]
    for name in ["all", "clean"]:
        keep = [
            g
            for g in groups
            if name == "all" or not g["legs"] or complete(g["legs"][0])
        ]
        books = {}
        for mode in MODES:
            rows = [
                {**g, **(resolved(g["legs"][0], mode) if g["legs"] else {})}
                for g in keep
            ]
            a = run(DS, rows, bps)
            if name == "all" and mode == "open":
                assert a["orders"] == base["orders"] and a["path"] == base["path"]
            books[mode] = {o["code"]: o["pnl"] for o in a["orders"]}
            flows.extend([[name, bps, mode, *x] for x in a["path"]])
            old, now = books["open"], books[mode]
            lost = old.keys() - now.keys()
            added = now.keys() - old.keys()
            same = now.keys() & old.keys()
            s = dict(
                **a["summary"],
                skips=len(a["skipped"]),
                lost=len(lost),
                added=len(added),
                common=len(same),
                lost_effect=-sum(old[k] for k in sorted(lost)),
                added_effect=sum(now[k] for k in sorted(added)),
                price_effect=sum(now[k] - old[k] for k in sorted(same)),
            )
            assert (
                abs(
                    sum(s[k] for k in ("lost_effect", "added_effect", "price_effect"))
                    + sum(old.values())
                    - s["profit"]
                )
                < 1e-5
            )
            out[name + "_" + mode] = s
        for g in keep:
            lines.append(
                dict(
                    sample=name,
                    bps=bps,
                    date=g["date"],
                    code=g["code"],
                    eligible=bool(g["legs"]),
                    **{mode: x.get(g["code"], None) for mode, x in books.items()},
                )
            )
    return out, lines, flows


def interval(series):
    n = len(DS)
    x = np.array([series.get(d, np.nan) for d in DS])
    j = np.random.default_rng(247).integers(n, size=(9999, (n + 20) // 21))
    idx = (j[:, :, None] + np.arange(21)) % n
    a = x[idx.reshape(len(j), -1)[:, :n]]
    return np.nanpercentile(np.nanmean(a, axis=1), [2.5, 97.5]).tolist()


def stats(groups):
    events = []
    for g in groups:
        legs = g["legs"]
        if legs and len(legs) != 6:
            continue
        for mode in MODES:
            t = [resolved(r, mode) for r in legs] if legs else [{}] * 6
            net = value(t[0], 15)
            old = mean(value(x, 0) for x in t[1:])
            events.append(
                {
                    "date": g["date"],
                    "code": g["code"],
                    "mode": mode,
                    "eligible": bool(legs),
                    "clean": all(map(complete, legs)),
                    "filled": bool(t[0]),
                    "net": net,
                    "old": old,
                    "delta": net - old,
                    "equal": net - mean(value(x, 15) for x in t[1:]),
                    "double": value(t[0], 30) - old,
                }
            )
    frame = pd.DataFrame(events)
    frame.to_csv(HERE / "pairs.csv", index=False)
    data = {}
    for mode in MODES:
        z = frame[frame["mode"] == mode]
        eligible = z[z.eligible]
        clean = eligible[eligible.clean]
        for scope, b in dict(
            strict=clean,
            orders=eligible,
            opportunities=z,
            strict_all=z[z.clean],
            sh=clean[clean.code.str.startswith("11")],
            sz=clean[clean.code.str.startswith("12")],
            **{
                str(y): clean[clean.date.str.startswith(str(y))]
                for y in range(2023, 2027)
            },
        ).items():
            day = b.groupby("date")[["net", "old", "delta", "equal", "double"]].mean()
            data[scope + "_" + mode] = dict(
                n=len(b),
                filled=int(b.filled.sum()),
                days=len(day),
                **day.mean().to_dict(),
                trim=day.delta.sort_values().iloc[:-5].mean() if len(day) > 5 else None,
                ci=interval(day.delta)
                if scope in ("strict", "orders", "opportunities", "strict_all")
                else None,
            )
    daily_delta = (
        frame[frame.eligible & frame.clean]
        .groupby(["date", "mode"])
        .delta.mean()
        .unstack()
    )
    for mode in MODES[1:]:
        change = daily_delta[mode] - daily_delta.open
        data[mode + "_effect"] = {"mean": change.mean(), "ci": interval(change)}
    return data


def main():
    groups = evaluate()
    accounts = {}
    orders = []
    flows = []
    for b in (15, 30):
        accounts[b], a, p = results(groups, b)
        orders += a
        flows += p
    pd.DataFrame(orders).to_csv(HERE / "pnl.csv", index=False)
    pd.DataFrame(
        flows, columns=["sample", "bps", "mode", "date", "cash", "market", "equity"]
    ).to_csv(HERE / "nav.csv", index=False)
    m.write(HERE / "results.json", {"accounts": accounts, "pairs": stats(groups)})


if __name__ == "__main__":
    main()
