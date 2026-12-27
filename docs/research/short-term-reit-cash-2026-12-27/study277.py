"""L-277. Prices in mills, cash entitlements in 1e-5 yuan, money in microyuan. Returns in bp."""

import gzip
import json
import math
import sys
from collections import Counter, defaultdict
from functools import lru_cache
from statistics import mean, median

import numpy as np
from fetch277 import DAILY, ROOT

sys.path.insert(0, str(DAILY.parent))
from study276 import SLOT, START, M, prepare

RULES = {"before": (-2, -1), "cross": (-1, 0), "after": (0, 3)}
BARS = ["10:30:00", "11:30:00", "14:00:00", "15:00:00"]


def mid(daily, bar):
    if sorted(bar) != BARS or not daily:
        return None
    a, b, _c, d = [bar[h] for h in BARS]
    if [
        a[0],
        max(x[1] for x in bar.values()),
        min(x[2] for x in bar.values()),
        d[3],
    ] != daily[:4]:
        return None
    return b[0] if b[4] and b[0] else None


def eligible(q, i):
    if i < 20:
        return None
    past = q[i - 20 : i]
    if any(not (r["op"] and r["v"] and r["a"]) for r in past):
        return None
    amt = median(r["a"] for r in past)
    if amt >= 3000000:
        return amt, median(r["v"] for r in past)


def known(ev, day, i, h):
    return any(pub < day and i - 3 <= x <= i + h for pub, x in ev)


def trade(q, i, h, mode):
    if mode in ("base", "double", "tick"):
        return execute(q, i, h, mode)
    k1, k2 = {
        "close": ("cl", "cl"),
        "hour": ("mid", "mid"),
        "buy": ("mid", "op"),
        "sell": ("op", "mid"),
    }[mode]
    if not q[i][k1] or not q[i + h][k2]:
        return None
    return execute(q, i, h, mode, k1, k2)


def execute(q, i, h, mode="base", k1="op", k2="op"):
    a = q[i]
    tick = int(mode == "tick")
    f = 1 + int(mode == "double")
    price = a[k1] + tick
    lim = a["ref"] * 105 // 10000
    if not a["v"] or not a[k1] or price > lim or a[k1] * 100000 >= 1095 * a["ref"]:
        return {"net": 0.0, "gross": 0.0, "status": "miss", "cash": 0.0, "price": 0.0}
    div = 0
    for j in range(i + 1, min(len(q), i + h + 11)):
        z = q[j]
        div += z["div"]
        if j < i + h:
            continue
        if k2 == "mid" and z["v"] and not z[k2]:
            return None
        if z["v"] and z[k2] * 100000 > 905 * z["ref"]:
            break
    else:
        j = None
    px = q[j][k2] - tick if j is not None else 0
    return {
        "net": 10000 * ((px * (1000 - f) + div * 10) / (price * (1000 + f)) - 1),
        "gross": 10000 * ((px * 100 + div) / (price * 100) - 1),
        "cash": 100 * div / price,
        "price": 10000 * (px / price - 1),
        "status": "loss" if j is None else "late" if j > i + h else "fill",
        "exit": j,
    }


def capacity(vol):
    return int(vol // 10000) * 100


def account(ds, book, picks, h):
    held = {}
    cash = peak = START
    recv = 0
    dd = 0
    stats = Counter()
    trades = []
    curve = []
    for i, d in enumerate(ds):
        codes = sorted(picks.get(i, {}), key=lambda c: (-picks[i][c][0], c))
        slots = cash // SLOT
        stats["budget"] += max(0, len(codes) - slots)
        for c in codes[:slots]:
            if c in held:
                stats["held"] += 1
                continue
            a = book[c][i]
            lim = a["ref"] * 105 // 10000
            if not a["v"] or not a["op"] or a["op"] > lim:
                stats["miss"] += 1
                continue
            want = min(SLOT // (lim * 1001 * 100) * 100, capacity(picks[i][c][1]))
            size = min(want, capacity(a["v"]))
            if not size:
                stats["zero"] += 1
                continue
            if size < want:
                stats["cut"] += 1
            cash -= size * a["op"] * 1001
            stats["filled"] += 1
            held[c] = [i, size]
            trades.append([d, c, "buy", size, a["op"], want])
        value = 0
        for c, (start, n) in list(held.items()):
            a = book[c][i]
            if i > start:
                recv += n * a["div"] * 10
            if i >= start + h:
                sold = (
                    min(n, capacity(a["v"])) if a["op"] * 100000 > 905 * a["ref"] else 0
                )
                if sold:
                    cash += sold * a["op"] * 999
                    trades.append([d, c, "sell", sold, a["op"], n])
                n -= sold
                if n and i == start + h:
                    stats["delays"] += 1
                if n and (i >= start + h + 10 or i == len(ds) - 1):
                    stats["lost"] += 1
                    trades.append([d, c, "loss", n, 0, n])
                    n = 0
                if not n:
                    del held[c]
                    continue
                held[c][1] = n
            value += n * a["close"] * 10
        assert cash >= 0
        nav = cash + recv + value
        peak = max(peak, nav)
        dd = min(dd, nav / peak - 1)
        curve.append([d, cash, recv, value])
    assert not held
    return {
        "stats": stats,
        "profit": (cash + recv - START) / M,
        "receivable": recv / M,
        "drawdown": dd,
        "fill": stats["filled"] / sum(map(len, picks.values())),
    }, [trades, curve]


def evaluate(y):
    n = np.isfinite(y).sum(0)
    m = np.nanmean(y, axis=0)
    u = np.nan_to_num((y - m) / n)
    se = np.sqrt(
        (u * u).sum(0)
        + 2 * sum((1 - h / 21) * (u[h:] * u[:-h]).sum(0) for h in range(1, 21))
    )
    ends = np.cumsum(np.vstack((np.zeros((1, 3)), u, u[:21])), axis=0)
    idx = np.random.default_rng(277).integers(
        len(y), size=(19999, math.ceil(len(y) / 21))
    )
    last = (len(y) - 1) % 21 + 1
    delta = (
        (ends[idx[:, :-1] + 21] - ends[idx[:, :-1]]).sum(1)
        + ends[idx[:, -1] + last]
        - ends[idx[:, -1]]
    )
    return {
        "days": n.tolist(),
        "avg": m.tolist(),
        "t": (m / se).tolist(),
        "p": ((1 + (delta >= m - 1e-9).sum(0)) / 20000).tolist(),
        "ci": np.quantile(m + delta, [0.025, 0.975], axis=0).T.tolist(),
    }


def holm(ps):
    result = {}
    for k in sorted(ps, key=ps.get):
        result[k] = min(1, max([ps[k] * (len(ps) - len(result)), *result.values()]))
    return result


def avg(values):
    return mean(values) if values else None


def run(panel, bars):
    ds, book = prepare(panel)
    dates = {d: i for i, d in enumerate(ds)}
    qc = Counter()
    for c, q in book.items():
        for d, a in zip(ds, q):
            daily = panel["tape"][c].get(d)
            a["cl"] = daily[3] if daily else None
            bar = bars[c].get(d, {})
            a["mid"] = mid(daily, bar)
            if bar:
                qc["days"] += 1
                if a["mid"]:
                    qc["valid"] += 1
                    diff = abs(sum(x[4] for x in bar.values()) - a["v"])
                    qc["volume_diff_over_100"] += int(diff > 100)
    announcements = defaultdict(list)
    for c, _, pub, reg, ex, amount, _ in panel["events"]:
        assert dates[reg] + 1 == dates[ex] and amount == book[c][dates[ex]]["div"]
        announcements[c].append((pub, dates[ex]))

    @lru_cache(None)
    def ok(c, i):
        return eligible(book[c], i)

    def ctrl(c, i, h):
        return ok(c, i) and not known(announcements[c], ds[i], i, h)

    summaries = {}
    details = {}
    for key, (lo, hi) in RULES.items():
        h = hi - lo
        exclusions = Counter()
        picks = defaultdict(dict)
        for c, _, pub, reg, ex, amount, _ in panel["events"]:
            i = dates[ex] + lo
            if i + h >= len(ds):
                exclusions["end"] += 1
            elif pub >= ds[i]:
                exclusions["notice"] += 1
            elif not ok(c, i):
                exclusions["liquidity"] += 1
            else:
                assert c not in picks[i]
                picks[i][c] = ok(c, i)
        acc, ledger = account(ds, book, picks, h)
        results = {"excluded": exclusions, "account": acc}
        details[key] = {"ledger": ledger}
        for mode in ("base", "double", "tick", "close", "hour", "buy", "sell"):
            values = np.full((len(ds), 3), np.nan)
            days = []

            def tx(c, i, h=h, mode=mode):
                z = trade(book[c], i, h, mode)
                if z is None:
                    return None
                return [
                    z["net"],
                    z["gross"],
                    trade(book[c], i, h, "base")["net"],
                    trade(book[c], i, h, "base")["gross"],
                ]

            for i in sorted(picks):
                events = []
                a = {
                    c: v
                    for c in book
                    if c not in picks[i]
                    and ctrl(c, i, h)
                    and (v := tx(c, i)) is not None
                }
                for c in picks[i]:
                    r = trade(book[c], i, h, mode)
                    if r is None:
                        continue
                    assert c not in a
                    b = tx(c, i - 20) if ctrl(c, i - 20, h) else None
                    base = trade(book[c], i, h, "base")
                    intra = (
                        10000 * (book[c][i]["cl"] / book[c][i]["op"] - 1)
                        if base["status"] != "miss"
                        else 0
                    )
                    events.append(dict(c=c, base=base["net"], b=b, intra=intra, **r))
                if not events:
                    continue
                net = mean(e["net"] for e in events)
                ref = mean(e["base"] for e in events)
                match = [e for e in events if e["b"]]

                def gap(k, field, events=events, a=a, match=match):
                    return [
                        mean(e[field] for e in events) - mean(v[k] for v in a.values())
                        if a
                        else None,
                        avg([e[field] - e["b"][k] for e in match]),
                    ]

                row = [net, *gap(1, "net")]
                values[i] = row
                days.append(
                    dict(
                        d=ds[i],
                        events=events,
                        a=a,
                        row=row,
                        same=gap(0, "net"),
                        matched=[ref, *gap(3, "base")],
                        **{
                            k: mean(e[k] for e in events)
                            for k in ["cash", "price", "gross", "intra"]
                        },
                    )
                )
            details[key][mode] = days
            metrics = dict(
                days=np.isfinite(values).sum(0).tolist(),
                avg=np.nanmean(values, 0).tolist(),
                matched=np.nanmean(
                    np.array([d["matched"] for d in days], float), 0
                ).tolist(),
                same=np.nanmean(np.array([d["same"] for d in days], float), 0).tolist(),
                counts=Counter(e["status"] for d in days for e in d["events"]),
                noA=sum(len(d["events"]) for d in days if not d["a"]),
                noB=sum(e["b"] is None for d in days for e in d["events"]),
                **{
                    k: mean(d[k] for d in days)
                    for k in ["cash", "price", "gross", "intra"]
                },
            )
            if mode == "base":
                metrics.update(evaluate(values))
                metrics["median"] = np.nanmedian(values, axis=0).tolist()
                metrics["years"] = {
                    str(y): np.nanmean(
                        values[[d.startswith(str(y)) for d in ds]], 0
                    ).tolist()
                    for y in range(2021, 2027)
                    if any(d["d"].startswith(str(y)) for d in days)
                }
                metrics["split"] = [
                    np.nanmean(values[mask], 0).tolist()
                    for mask in (np.array(ds) < "2025", np.array(ds) >= "2025")
                ]
                metrics["trim"] = [
                    mean(sorted(col[np.isfinite(col)])[:-5]) for col in values.T
                ]
            results[mode] = metrics
        summaries[key] = results
    ps = holm({k: max(r["base"]["p"]) for k, r in summaries.items()})
    for k, r in summaries.items():
        b = r["base"]
        acc = r["account"]
        r["holm"] = ps[k]
        r["observe"] = bool(
            min(b["days"]) >= 100
            and min(b["avg"]) >= 10
            and min(b["t"]) >= 3
            and ps[k] <= 0.05
            and min(*b["trim"], *b["split"][0], *b["split"][1]) > 0
            and all(min(r[m]["avg"]) > 0 for m in ["double", "tick", "hour", "close"])
            and all(x >= 0.7 * y for x, y in zip(r["hour"]["days"], b["days"]))
            and acc["profit"] > 0
            and acc["fill"] >= 0.9
            and not acc["stats"]["lost"]
        )
    return {"qc": qc, "results": summaries}, details


if __name__ == "__main__":
    s, d = run(
        json.loads(gzip.decompress(DAILY.read_bytes())),
        json.loads(gzip.decompress((ROOT / "hours.json.gz").read_bytes()))["bars"],
    )
    (ROOT / "results.json").write_text(json.dumps(s, indent=2, allow_nan=False) + "\n")
    (ROOT / "details.json.gz").write_bytes(
        gzip.compress(
            json.dumps(d, separators=(",", ":"), allow_nan=False).encode(), mtime=0
        )
    )
    print(s["qc"])
    for k, r in s["results"].items():
        print(k, r["base"], r["holm"], r["account"])
