"""L-270. Prices in thousandths of one quotation point, cash P&L in CNY."""

import gzip
import json
import math
from collections import Counter
from datetime import date
from pathlib import Path
from statistics import mean

import numpy as np
import pandas as pd

ROOT = Path(__file__).resolve().parent
LIMIT = {"TS": 40, "TF": 96, "T": 160, "TL": 280}
CAP = 1000000


def fee(c, d):
    if c == "TS":
        return 106 if d <= "20231106" else 46
    return 106 if c == "TL" else 56


def bad(c, r):
    return not r.vol or not r.open or abs(r.open - r.prev) * 10000 >= LIMIT[c] * r.prev


def leading(prev):
    return min(prev, key=lambda k: (-prev[k].vol, k))


def shock(prices):
    changes = np.diff(prices).tolist()
    scale = sum(x * x for x in changes[:-1])
    x = changes[-1]
    if not scale or 80 * x * x < 9 * scale:
        return None
    return x / math.sqrt(scale / 20)


def outcome(c, side, bars, lag=1, field="open"):
    a, b = bars[lag], bars[lag + 3]
    if bad(c, a):
        return {"status": "skipped", "gross": 0, "net": 0, "double": 0}
    assert getattr(b, field) > 0
    gross = (getattr(b, field) - getattr(a, field)) * side * (20 if c == "TS" else 10)
    costs = fee(c, a.date) + fee(c, b.date)
    return {
        "status": "unverified" if bad(c, b) else "ok",
        "gross": gross,
        "net": gross - costs,
        "double": gross - 2 * costs,
    }


def load():
    data = pd.read_csv(ROOT / "treasury.csv.gz", dtype={"date": str})
    assert not data.duplicated(["date", "code"]).any()
    lag = data.groupby("code").settle.shift()
    assert (data.prev.eq(lag) | lag.isna()).all()
    return data


def signals(data, c):
    f = data[data.code.str[:-4] == c]
    dates = sorted(f.date.unique())
    assert dates == sorted(data.loc[data.date >= dates[0], "date"].unique())
    book = {d: {} for d in dates}
    for r in f.itertuples(index=False):
        book[r.date][r.code] = r
    months = sorted({d[:6] for d in dates[21:-5]})
    audit = Counter()
    events = []
    for i in range(21, len(dates) - 5):
        day = dates[i]
        a, b = book[dates[i - 1]], book[day]
        if a.keys() != b.keys():
            audit["list"] += 1
            continue
        k = leading(a)
        maturity = date.fromisoformat("20" + k[-4:] + "01")
        if a[k].vol < 1000 or (maturity - date.fromisoformat(day)).days < 10:
            audit["thinOrExpiry"] += 1
            continue
        history = [book[t].get(k) for t in dates[i - 21 : i + 1]]
        if not all(s and s.vol and s.close > 0 for s in history):
            audit["history"] += 1
            continue
        z = shock([s.close for s in history])
        if z is None:
            audit["small"] += 1
            continue
        oi = sum(b[j].oi - a[j].oi for j in b)
        if not oi:
            audit["flat"] += 1
            continue
        volume = sum(b[j].vol - a[j].vol for j in b)
        own = b[k].oi - a[k].oi
        expiry = bool(b.keys() - book[dates[i + 1]].keys())
        bars = [book[t][k] for t in dates[i : i + 6]]
        sign = 1 if z > 0 else -1
        rule = "M" if oi > 0 else "R"
        side = sign if oi > 0 else -sign
        costed = outcome(c, side, bars)
        late = outcome(c, side, bars, lag=2)
        end = outcome(c, side, bars, field="close")
        ev = {
            "date": day,
            "code": k,
            "rule": rule,
            "z": z,
            "sign": sign,
            "side": side,
            "expiry": expiry,
            "oi": oi,
            "own": own,
            "volume": volume,
            "idx": i,
            "entry": bars[1].date,
            "exit": bars[4].date,
            "open": bars[1].open,
            "out": bars[4].open,
            "gap": (bars[1].open - b[k].close) * side * (20 if c == "TS" else 10)
            if bars[1].open
            else None,
            **costed,
            "close": end["net"],
            "late": late["net"],
            "delayStatus": late["status"],
        }
        events.append(ev)
        audit[rule] += 1
    assert sum(audit.values()) == len(dates) - 26
    return events, book, dates, months, dict(audit)


def account(events, book, dates, c):
    unit = 20 if c == "TS" else 10
    nav = peak = CAP
    dd = 0
    min_free = CAP
    max_margin = 0
    end = -1
    trades = busy = overlap = shortfall = 0
    for e in events:
        i = e["idx"]
        e["book"] = "skipped"
        if i + 1 < end:
            e["book"] = "busy"
            overlap += 1
            continue
        if e["status"] == "skipped":
            continue
        if book[e["date"]][e["code"]].settle * unit / 5 > nav:
            e["book"] = "reserve"
            shortfall += 1
            continue
        e["book"] = "traded"
        trades += 1
        end = i + 4
        busy += 3
        path = []
        for day in dates[i + 1 : i + 5]:
            p = book[day][e["code"]]
            closing = day == e["exit"]
            cash = (
                nav + e["net"]
                if closing
                else nav
                + (p.settle - e["open"]) * e["side"] * unit
                - fee(c, e["entry"])
            )
            margin = 0 if closing else p.settle * unit // 5
            path.append([day, cash, margin])
            min_free = min(min_free, cash - margin)
            max_margin = max(margin, max_margin)
            peak = max(peak, cash)
            dd = min(dd, cash / peak - 1)
        nav += e["net"]
        e["path"] = path
    return {
        "profit": nav - CAP,
        "dd": dd,
        "trades": trades,
        "busy": busy,
        "idle": 1 - busy / (len(dates) - 24),
        "minFree": min_free,
        "maxMargin": max_margin,
        "overlap": overlap,
        "shortfall": shortfall,
    }


def inference(value, h):
    n = len(h)
    assert abs(sum(h)) < 1e-6
    lrv = h @ h + 2 * sum((1 - i / 7) * (h[:-i] @ h[i:]) for i in range(1, 7))
    assert lrv > 0
    starts = np.random.default_rng(270).integers(n, size=(19999, (n + 5) // 6))
    delta = sum(h[(starts[:, : (n + 5 - i) // 6] + i) % n].sum(1) for i in range(6))
    return {
        "t": value / math.sqrt(lrv),
        "ci": (value + np.quantile(delta, [0.025, 0.975])).tolist(),
        "p": (int((delta >= value - 1e-9).sum()) + 1) / 20000,
    }


def compare(events, baseline, months):
    # Derivative of sum_s w_s(meanNet_s - meanControl_s) including changing sign weights.
    pos = {m: i for i, m in enumerate(months)}
    ctr = {s: [-e["gross"] for e in baseline if e["sign"] == s] for s in (-1, 1)}
    ref = {s: mean(v) for s, v in ctr.items()}
    n = len(events)
    w = {s: sum(e["sign"] == s for e in events) / n for s in ctr}
    avg = mean(e["net"] for e in events)
    ctrl = sum(w[s] * ref[s] for s in ctr)
    diff = avg - ctrl
    h = np.zeros(len(months))
    g = h.copy()
    for e in events:
        j = pos[e["date"][:6]]
        e["control"] = ref[e["sign"]]
        h[j] += (e["net"] - avg) / n
        g[j] += (e["net"] - e["control"] - diff) / n
    for e in baseline:
        s = e["sign"]
        g[pos[e["date"][:6]]] -= w[s] * (-e["gross"] - ref[s]) / len(ctr[s])
    return {
        "net": avg,
        "control": ctrl,
        "diff": diff,
        "main": inference(avg, h),
        "excess": inference(diff, g),
    }


def grouped(events):
    return {"n": len(events), "net": mean(e["net"] for e in events) if events else None}


def summarize(events, other, book, dates, c, months):
    out = compare(events, other, months)
    mid = months[len(months) // 2]
    split = {
        "up": [],
        "down": [],
        "higherVolume": [],
        "otherVolume": [],
        "opposite": [],
        "sameOrFlat": [],
        "expiry": [],
        "ordinary": [],
    }
    for e in events:
        split["up" if e["sign"] > 0 else "down"].append(e)
        split["higherVolume" if e["volume"] > 0 else "otherVolume"].append(e)
        split["opposite" if e["own"] * e["oi"] < 0 else "sameOrFlat"].append(e)
        split["expiry" if e["expiry"] else "ordinary"].append(e)
    out.update(
        n=len(events),
        wins=sum(e["net"] > 0 for e in events),
        meanZ=mean(abs(e["z"]) for e in events),
        split={k: grouped(v) for k, v in split.items()},
        status=dict(Counter(e["status"] for e in events)),
        delayed=dict(Counter(e["delayStatus"] for e in events)),
        mid=mid,
        first=mean(e["net"] for e in events if e["date"][:6] < mid),
        last=mean(e["net"] for e in events if e["date"][:6] >= mid),
        trim=mean(sorted(e["net"] for e in events)[:-5]),
        gap=mean(e["gap"] for e in events if e["gap"] is not None),
        account=account(events, book, dates, c),
        p=max(out["main"]["p"], out["excess"]["p"]),
    )
    for k in ("gross", "late", "close", "double"):
        out[k] = mean(e[k] for e in events)
    return out


def correct(results):
    old = 0
    for i, key in enumerate(sorted(results, key=lambda k: results[k]["p"])):
        r = results[key]
        old = min(1, max(old, r["p"] * (len(results) - i)))
        r["holm"] = old
        a = r["account"]
        r["watch"] = bool(
            old <= 0.05
            and min(r["main"]["t"], r["excess"]["t"]) >= 3
            and min(
                r[k]
                for k in (
                    "first",
                    "last",
                    "trim",
                    "late",
                    "close",
                    "double",
                    "net",
                    "diff",
                )
            )
            > 0
            and r["status"].get("ok", 0) >= 60
            and "unverified" not in r["status"]
            and "unverified" not in r["delayed"]
            and a["trades"] >= 40
            and a["profit"] > 0
            and a["minFree"] >= 0
            and not a["shortfall"]
        )


def main():
    data = load()
    stats = {}
    trades = {}
    audit = {}
    for c in LIMIT:
        events, book, dates, months, counts = signals(data, c)
        audit[c] = {
            "from": dates[0],
            "to": dates[-1],
            "months": months,
            "counts": counts,
        }
        for rule in ("M", "R"):
            key = c + "-" + rule
            trades[key] = [e for e in events if e["rule"] == rule]
            stats[key] = summarize(
                trades[key],
                [e for e in events if e["rule"] != rule],
                book,
                dates,
                c,
                months,
            )
    correct(stats)
    (ROOT / "results.json").write_text(
        json.dumps({"audit": audit, "rules": stats}, indent=2, allow_nan=False) + "\n"
    )
    (ROOT / "events.json.gz").write_bytes(
        gzip.compress(
            json.dumps(trades, separators=(",", ":"), allow_nan=False).encode(), mtime=0
        )
    )
    for k, s in stats.items():
        print(
            k,
            s["n"],
            s["status"],
            s["delayed"],
            [round(s[f], 2) for f in ("gross", "net", "diff", "first", "last", "holm")],
            s["watch"],
        )


if __name__ == "__main__":
    main()
