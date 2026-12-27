"""L-280, returns internally in decimal units, summaries in bp or % as named."""

import csv
import itertools
from bisect import bisect_right

import numpy as np

from fetch280 import HERE, MARKETS, gzip, json, write

MONTHS = [
    f"{y}-{m:02d}"
    for y in range(2014, 2027)
    for m in range(1, 13)
    if (y, m) <= (2026, 10)
]
N = len(MONTHS)
FEE = 0.0008
REGIONS = ("CN HK TW JP KR IN", "UK DE FR CH", "CA AU")


def read(name):
    with gzip.open(HERE / name) as f:
        return json.load(f)


def scale(k, d):
    if k == "TW" and d < "2014":
        return 0.25
    if k == "JP":
        if d < "2015":
            return 0.1
        if d in ["2026-03-30", "2026-03-31"]:
            return 10
    if k == "IN" and d in ["2019-12-19", "2019-12-20"]:
        return 10
    return 1


def clean(k, t):
    bars = {}
    div = {}
    multiplier = 1.0
    for d, b in sorted(t["bars"].items()):
        if d < "2013-09":
            continue
        bars[d] = [z * scale(k, d) if z and i != 4 else z for i, z in enumerate(b)]
    dates = [d for d, b in bars.items() if b[1] and b[5]]
    factors = {}
    for d, v in t["actions"].get("dividends", {}).items():
        if d < "2014":
            continue
        amount = v / (
            4 if k == "TW" and d < "2015" else 10 if k == "JP" and d < "2016" else 1
        )
        div[d] = amount
        if v != amount or k == "UK" or (k == "KR" and d == "2023-07-28"):
            i = bisect_right(dates, d) - 1
            assert dates[i] == d and i > 0
            pre, post = bars[dates[i - 1]], bars[d]
            factors[d] = (1 - amount / pre[1]) / (pre[5] / pre[1] * post[1] / post[5])
    for d in reversed(dates):
        bars[d][5] *= multiplier
        multiplier *= factors.get(d, 1)
    return bars, div, factors


def external(k):
    if k == "CN":
        folder = "../short-term-etf-dividend-2026-12-25/"
        b = read(folder + "quotes.json.gz")["510300"]["bars"]
        dv = {
            t["ex"]: t["cash"]
            for t in read(folder + "actions.json.gz")
            if t["code"] == "510300"
        }
    else:
        folder = "../short-term-south-placebo-2026-12-26/"
        b = read(folder + "market.json.gz")["hk02800"]
        with (HERE / folder / "dividends.csv").open() as f:
            dv = {t["day"]: float(t["amount"]) for t in csv.DictReader(f)}
    return {d: z[:5] + [z[1]] for d, z in b.items()}, dv


def ok(b):
    return bool(
        b and all(v and v > 0 for v in b) and b[3] <= min(b[:2]) <= max(b[:2]) <= b[2]
    )


def net(g, fee=FEE):
    return (1 + g) * (1 - fee) / (1 + fee) - 1


def leg(days, bars, dv, i, j, mode="adj", op=False):
    a = days[i]
    b = days[j]
    row = {"buy": a, "sell": b, "delay": None, "g": 0.0, "n": 0.0}
    if not ok(bars.get(a)):
        return row
    for delta in range(11):
        end = days[j + delta]
        if ok(bars.get(end)):
            break
    else:
        row.update(delay=11, g=-1.0, n=-1.0, exit=days[j + 10])
        return row

    def px(d):
        z = bars[d]
        p = z[5] if mode == "adj" else z[1]
        return p * z[0] / z[1] if op else p

    inc = sum(v for day, v in dv.items() if a < day <= end) if mode == "cash" else 0
    g = (px(end) + inc) / px(a) - 1
    row.update(delay=delta, g=g, n=net(g), exit=end)
    return row


def windows(days, bars, dv, mode="adj", op=False):
    result = []
    for m in MONTHS:
        last = bisect_right(days, m + "-31") - 1
        assert days[last][:7] == m and days[last + 1][:7] > m
        pts = [last + offset + int(op) for offset in (-16, -10, -4, 2)]
        result.append(
            [leg(days, bars, dv, i, j, mode, op) for i, j in itertools.pairwise(pts)]
        )
    return result


def matrix(rows, double=False):
    cases = []
    for group in rows:
        c, p, r = group
        n = net(r["g"], 2 * FEE) if double and r["delay"] is not None else r["n"]
        cases.append([n, n - (p["g"] + c["g"]) / 2, n - c["g"]])
    return np.array(cases)


def avg(data):
    return (10000 * np.mean(data, axis=0)).tolist()


def account(rows, bars, days):
    high = capital = 100.0
    dd = 0.0
    log = {}
    end = ""
    for _, _, r in rows:
        if r["delay"] is None:
            continue
        a, b = r["buy"], r["exit"]
        assert a > end
        end = b
        base = last = bars[a][5]
        for d in days[bisect_right(days, a) - 1 : bisect_right(days, b)]:
            if ok(bars.get(d)):
                last = bars[d][5]
            val = (
                capital / (1 + FEE) * last / base if d != b else capital * (1 + r["n"])
            )
            log[d] = val
            high = max(val, high)
            dd = min(dd, val / high - 1)
        capital = val
    return {
        "annual_pct": ((capital / 100) ** (12 / len(rows)) - 1) * 100,
        "dd_pct": dd * 100,
        "terminal": capital,
    }, log


def study(k, db, cals):
    name, index, cal = MARKETS[k]
    t = db[name]
    ix = db[index]["bars"]
    bars, dv, fac = clean(k, t)
    tape = sorted(d for d, b in bars.items() if ok(b) and (ix.get(d) or 0) > 0)
    valid_days = set(cals[cal])
    extra = sorted(
        d
        for d, b in bars.items()
        if d >= "2013-12" and b[4] and b[4] > 0 and d not in valid_days
    )
    days = sorted(set(cals[cal]) | (set(extra) if k == "IN" else set()))
    rows = windows(days, bars, dv)
    data = matrix(rows)
    shots = {
        "raw": windows(days, t["bars"], {}),
        "cash": windows(days, bars, dv, "cash"),
        "price": windows(days, bars, {}, "price"),
        "opens": windows(days, bars, dv, op=True),
        "tape": windows(tape, bars, dv),
    }
    if k in ("CN", "HK"):
        shots["external"] = windows(days, *external(k), mode="cash")
    acc, nav = account(rows, bars, days)
    stats = {tag: avg(matrix(r)) for tag, r in shots.items()}
    stats.update(
        double=avg(matrix(rows, True)),
        early=avg(data[:72]),
        late=avg(data[72:]),
        recent=avg(data[-46:]),
        trim=avg(np.sort(data, axis=0)[:-10]),
    )
    idx = []
    for group in rows:
        if all(ix.get(t[key]) for t in group for key in ["buy", "sell"]):
            c, p, r = [ix[t["sell"]] / ix[t["buy"]] - 1 for t in group]
            idx.append([r, r - (c + p) / 2, r - c])
    moves = [(d, b[5]) for d, b in bars.items() if b[5]]
    changes = [
        (d, p / q - 1)
        for (_, q), (d, p) in itertools.pairwise(moves)
        if abs(p / q - 1) > 0.18 and "2014" <= d < "2026-11-05"
    ]
    summary = dict(
        **acc,
        raw_dd=account(shots["raw"], t["bars"], days)[0]["dd_pct"],
        mean=avg(data),
        win_pct=float((data[:, 0] > 0).mean() * 100),
        diagnostics=stats,
        index_bp=avg(idx),
        index_n=len(idx),
        large=changes,
        extra=extra,
        complete=sum(all(v["delay"] == 0 for v in group) for group in rows),
        missed=[sum(g[i]["delay"] is None for g in rows) for i in range(3)],
        delays=[sum(bool(g[i]["delay"]) for g in rows) for i in range(3)],
        gross=avg([[t["g"] for t in group] for group in rows]),
        tape_changed=sum(
            [z["buy"] for z in g] + [g[-1]["sell"]]
            != [z["buy"] for z in h] + [h[-1]["sell"]]
            for g, h in zip(rows, shots["tape"])
        ),
    )
    return summary, data, {"main": rows, "checks": shots, "nav": nav, "factors": fac}


def hac(x):
    z = x - x.mean(0)
    s = (z * z).sum(0)
    for h in range(1, 7):
        s += 2 * (1 - h / 7) * (z[h:] * z[:-h]).sum(0)
    return x.sum(0) / np.sqrt(s)


def inference(x):
    rng = np.random.default_rng(280)
    starts = rng.integers(N, size=(19999, N // 7))
    blocks = sum(np.roll(x, -j, axis=0) for j in range(7)) / 7
    mu = x.mean(0)
    centered = blocks[starts].mean(1) - mu
    p = ((centered >= mu).sum(0) + 1) / 20000
    ci = np.percentile(centered, [2.5, 97.5], axis=0) + mu
    return [
        {"t": t.tolist(), "p": pp.tolist(), "interval_bp": b.T.tolist()}
        for t, pp, b in zip(hac(x), p, (ci * 10000).transpose(1, 0, 2))
    ]


def holm(p):
    order = np.argsort(p)
    return np.minimum(
        1, np.maximum.accumulate(np.array(p)[order] * np.arange(len(p), 0, -1))
    )[np.argsort(order)]


def rotate(details):
    # average across countries first. Each month all markets receive the same cyclic relabeling.
    gross = np.mean(
        [[[t["g"] for t in group] for group in q["main"]] for q in details.values()],
        axis=0,
    )
    paid = np.mean(
        [[[t["n"] for t in group] for group in q["main"]] for q in details.values()],
        axis=0,
    )
    scores = paid - (gross.sum(1, keepdims=True) - gross) / 2
    sel = np.random.default_rng(281).integers(3, size=(19999, N))
    sim = scores[np.arange(N), sel].mean(1)
    return float((1 + (sim >= scores[:, 2].mean()).sum()) / 20000)


def eligible(s, loss):
    return bool(
        s["complete"] >= 145
        and not loss
        and s["annual_pct"] > 0
        and s["mean"][0] > 0
        and min(s["mean"][1:]) >= 10
        and min(s["t"][1:]) >= 3
        and s["holm"] <= 0.05
        and all(
            min(s["diagnostics"][key][1:]) > 0
            for key in ["early", "late", "trim", "double", "opens", "cash"]
        )
    )


def run():
    db = read("markets.json.gz")
    cal = read("calendar.json.gz")["days"]
    summaries = {}
    panels = []
    details = {}
    for k in MARKETS:
        summaries[k], panel, details[k] = study(k, db, cal)
        panels.append(panel)
    allx = np.stack(panels, axis=1)
    pool = allx.mean(1)
    stats = inference(np.concatenate((allx, pool[:, None, :]), axis=1))
    for k, s, h in zip(MARKETS, stats, holm([max(z["p"][1:]) for z in stats[:-1]])):
        z = summaries[k]
        z.update(s, holm=float(h))
        z["observe"] = eligible(
            z, any(t["delay"] == 11 for group in details[k]["main"] for t in group)
        )
    pooled = dict(
        **stats[-1],
        mean=avg(pool),
        rotation_p=rotate(details),
        monthly_median=avg(np.median(allx, axis=1)),
        ex_region={
            r: avg(allx[:, [k not in r.split() for k in MARKETS]].mean(1))
            for r in REGIONS
        },
        diagnostics={
            tag: np.mean(
                [s["diagnostics"][tag] for s in summaries.values()], 0
            ).tolist()
            for tag in summaries["JP"]["diagnostics"]
        },
        trim_common=avg(np.sort(pool, axis=0)[:-10]),
        loo_min=avg((pool.sum(0) - pool.max(0))[None, :] / (N - 1)),
        positive_months=(pool > 0).sum(0).tolist(),
    )
    write("windows", {"months": MONTHS, "results": details})
    (HERE / "results.json").write_text(
        json.dumps(
            {"markets": summaries, "pooled": pooled},
            ensure_ascii=False,
            indent=2,
            allow_nan=False,
        )
        + "\n"
    )
    for k, z in summaries.items():
        print(
            k,
            z["complete"],
            np.round(z["mean"], 2),
            np.round(z["t"], 2),
            z["holm"],
            z["large"],
        )
    print(pooled)


if __name__ == "__main__":
    run()
