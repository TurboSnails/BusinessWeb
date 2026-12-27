"""Independent cash, calendar and inference audit. No unobservable liquidity is used for entry."""

import gzip
import json
from collections import defaultdict
from datetime import UTC, date, datetime
from math import floor, prod
from pathlib import Path
from statistics import mean

import numpy as np

HERE = Path(__file__).resolve().parent
REG = HERE.parent
TICKERS = ["XLB", "XLE", "XLF", "XLI", "XLK", "XLP", "XLU", "XLV", "XLY"]


def read(f):
    return json.loads(
        gzip.decompress(f.read_bytes()) if f.suffix == ".gz" else f.read_bytes()
    )


def build(cash):
    bars = {}
    for k in TICKERS:
        q = read(
            REG / "sector-rotation-2026-11-26/inputs/raw" / f"{k}_yahoo_chart.json"
        )["chart"]["result"][0]
        r = q["indicators"]["quote"][0]
        raw = {}
        for i, stamp in enumerate(q["timestamp"]):
            d = datetime.fromtimestamp(stamp, UTC).strftime("%Y-%m-%d")
            scale = (
                2
                if k in ("XLE", "XLB", "XLY", "XLK", "XLU") and d < "2025-12-05"
                else (1.231 if k == "XLF" and d < "2016-09-19" else 1)
            )
            raw[d] = [
                r["open"][i] * scale,
                r["close"][i] * scale,
                r["volume"][i] / scale,
                r["close"][i],
            ]
        bars[k] = raw
    bars["SPY"] = {
        d: [v[0], v[1], v[4], v[1]]
        for d, v in read(REG / "short-term-bond-end-2026-12-25/data/SPY.json.gz")[
            "rows"
        ].items()
    }
    pay = read(HERE / "spy-pay.json")
    cash["SPY"] = {
        d: [v, pay[d]]
        for d, v in read(REG / "short-term-mix-rebalance-2026-12-26/spy.json")[
            "cash"
        ].items()
    }
    cash["XLF"]["2016-09-19"][0] = 4.5292
    return bars


def dates_for_months(ds):
    months = defaultdict(list)
    for d in sorted([*ds, "2012-10-29", "2012-10-30"]):
        months[d[:7]].append(d)
    names = list(months.keys())
    for i, m in enumerate(names):
        if "2002-01" <= m <= "2026-10":
            s = months[m]
            yield (
                m,
                months[names[i - 13]][-1],
                months[names[i - 2]][-1],
                months[names[i - 1]][-1],
                s[-17],
                s[-11],
                s[-5],
                months[names[i + 1]][1],
            )


def split(k, d):
    return 2 if k in ("XLE", "XLB", "XLY", "XLK", "XLU") and d == "2025-12-05" else 1


def recompute(day, quotes, divs, orig):
    where = {d: i for i, d in enumerate(day)}
    windows = defaultdict(list)
    rank_mean = []
    for m, s, e, t, u, p, v, z in dates_for_months(day):
        h = {}
        a = {}
        for k in TICKERS:
            q = quotes[k]
            h[k] = q[t][3] / max(q[d][3] for d in day[where[t] - 251 : where[t] + 1])
            a[k] = (
                q[e][1]
                / q[s][1]
                * prod(1 + x / q[d][1] for d, (x, _) in divs[k].items() if s < d <= e)
            )
            if s < "2025-12-05" <= e:
                a[k] *= split(k, "2025-12-05")
        for meth, metric in [("H", h), ("M", a)]:
            order = sorted(TICKERS, key=lambda k: (metric[k], k))
            for style, names in [
                ("top", order[-2:]),
                ("omit", order[2:]),
                ("low", order[:2]),
            ]:
                key = meth + style
                saved = orig["events"][key][len(windows[key])]
                lo, hi = (v, z) if style == "low" else (p, v)
                assert (lo, hi, names) == (
                    day[saved["start"]],
                    day[saved["end"]],
                    [TICKERS[i] for i in saved["ids"]],
                )
                windows[key].append([m, lo, hi, names, u, p])
        for code, left, right in [("P", p, v), ("R", v, z)]:
            for lab, chosen in [("market", TICKERS), ("spy", ["SPY"])]:
                windows[code + lab].append([m, left, right, chosen, u, p])
        if "2002-01" <= m <= "2023-10" and m != "2012-10":
            r = [trade(k, day, where, p, v, quotes, divs, 0, 0)[0] for k in order]
            rank_mean.append((m, mean(r[-2:]) - mean(r[:2])))
    return windows, where, rank_mean


def trade(k, day, where, lo, hi, quotes, divs, field=1, fee=0.0005):
    quote = quotes[k]
    unit = 1
    income = []
    for d in day[where[lo] + 1 : where[hi] + 1]:
        unit *= split(k, d)
        if d in divs[k]:
            x, t = divs[k][d]
            income.append((unit * x, t))
    cost = quote[lo][field] * (1 + fee)
    out = quote[hi][field] * (1 - fee) * unit + sum(x for x, t in income)
    return 1e4 * (out - cost) / cost, cost, out - cost, income, unit


def run_account(key, windows, day, where, q, divs, orig):
    equity = 100000
    peak = equity
    dd = 0.0
    pending = []
    capvol = turnover = delta = 0.0
    count = bad = 0
    months = set()
    path = []
    ev = []
    verify = key in orig["events"]
    for j, (m, lo, hi, ks, u, p) in enumerate(windows):
        trades = {k: trade(k, day, where, lo, hi, q, divs) for k in ks}
        gross = mean(trade(k, day, where, lo, hi, q, divs, 1, 0)[0] for k in ks)
        net = mean(x[0] for x in trades.values())
        late = mean(
            trade(k, day, where, day[where[lo] + 1], day[where[hi] + 1], q, divs, 0)[0]
            for k in ks
        )
        ev.append([m, gross, net, late])
        if verify:
            a = net - mean(
                trade(k, day, where, lo, hi, q, divs, 1, 0)[0] for k in TICKERS
            )
            e = {k: trade(k, day, where, u, p, q, divs, 1, 0)[0] for k in TICKERS}
            b = a - mean(e[k] for k in ks) + mean(e.values())
            assert np.allclose(
                [net, a, b], orig["events"][key][j]["base"][:3], atol=1e-7, rtol=0
            )
        start = equity
        allocation = (start - sum(x for x, pay in pending if pay > lo)) / len(ks)
        shares = []
        for k in ks:
            _, cost, profit, income, unit = trades[k]
            n = floor(allocation / cost)
            shares.append(n)
            assert n > 0
            buy, sell = q[k][lo][2], q[k][hi][2] / unit
            cap = min(n, floor(min(buy, sell) / 100))
            count += 2
            bad += int(n > buy * 0.01) + int(n > sell * 0.01)
            if cap < n:
                months.add(m)
            turnover += n * cost
            capvol += cap * cost
            delta += (cap - n) * profit
            pending.extend((n * x, pay) for x, pay in income)
            equity += n * profit
        if verify:
            old = orig["accounts"][key]["orders"][j]
            assert shares == old[1] and abs(equity - old[3]) < 1e-5
        for d in day[where[lo] : where[hi] + 1]:
            value = start
            for k, n in zip(ks, shares):
                value += n * trade(k, day, where, lo, d, q, divs, 1, 0.0005)[2]
                if d != hi:
                    value += (
                        n
                        * q[k][d][1]
                        * 0.0005
                        * trade(k, day, where, lo, d, q, divs, 1, 0)[4]
                    )
            peak = max(value, peak)
            dd = min(dd, value / peak - 1)
            path.append([d, round(value, 6)])
    if verify:
        assert np.allclose(
            [z for d, z in path],
            [z for d, z in orig["accounts"][key]["nav"]],
            atol=0.00001,
            rtol=0,
        )
    years = (
        date.fromisoformat(path[-1][0]) - date.fromisoformat(path[0][0])
    ).days / 365.25
    return (
        {
            "end": equity,
            "cagr": (equity / 1e5) ** (1 / years) - 1,
            "dd": dd,
            "excess": bad,
            "sides": count,
            "months": len(months),
            "keep": capvol / turnover,
            "change": delta,
        },
        ev,
        path,
    )


def summary(x):
    return [mean(x), mean(x[:156]), mean(x[156:]), mean(sorted(x)[:-10])]


def verify_stats(rows, result):
    x = np.array([r["base"][1:3] for r in rows])
    n = len(x)
    starts = np.random.default_rng(279).integers(0, n, size=(19999, (n + 6) // 7))
    samples = ((starts[:, :, None] + np.arange(7)) % n).reshape(len(starts), -1)[:, :n]
    for j in range(2):
        v = x[:, j]
        p = (1 + int((v[samples].mean(1) >= v.mean() * 2 - 1e-9).sum())) / 20000
        se = np.linalg.norm(np.convolve(v - v.mean(), np.ones(7))) / np.sqrt(7) / n
        assert result["p"][j] == p and abs(result["t"][j] - v.mean() / se) < 1e-7


def main():
    data = read(HERE / "inputs.json.gz")
    orig = read(HERE / "windows.json.gz")
    res = read(HERE / "results.json")
    q = build(data["cash"])
    day = sorted(q["XLB"])
    windows, where, paired = recompute(day, q, data["cash"], orig)
    accounts = {}
    sets = {}
    paths = {}
    for code, w in windows.items():
        accounts[code], sets[code], paths[code] = run_account(
            code, w, day, where, q, data["cash"], orig
        )
        if code in orig["events"]:
            verify_stats(orig["events"][code], res["etf"][code])
    diag = {}
    for name in ("Pmarket", "Pspy", "Rmarket", "Rspy", "Mlow", "Hlow"):
        seq = sets[name]
        diag[name] = {
            k: summary([r[j] for r in seq])
            for j, k in enumerate(["gross", "net", "nextOpen"], 1)
        }
        if name.endswith("low"):
            for ctrl in ("Rmarket", "Rspy"):
                diag[name][ctrl] = summary(
                    [r[2] - s[2] for r, s in zip(seq, sets[ctrl])]
                )
    kf = {
        m[:4] + "-" + m[4:]: 10000
        * (prod(1 + r[-1] / 1e4 for r in g) - prod(1 + r[0] / 1e4 for r in g))
        for m, w, d, g in data["french"]
        if w == "P"
    }
    for m, v in kf.items():
        assert abs(v - orig["groups"][m.replace("-", "")]["P"][0]) < 1e-7
    calendar = {m: ds for m, w, ds, g in data["french"] if w == "P"}
    for row in orig["events"]["Mtop"]:
        key = row["month"].replace("-", "")
        if key in calendar:
            ds = [d.replace("-", "") for d in day[row["start"] + 1 : row["end"] + 1]]
            assert (ds != calendar[key]) == (key == "201210")
    comp = {
        "n": len(paired),
        "sector": mean(s for m, s in paired),
        "stocks": mean(kf[m] for m, s in paired),
    }
    result = {"accounts": accounts, "performance": diag, "matched": comp}
    (HERE / "audit.json").write_text(
        json.dumps(result, indent=2, allow_nan=False) + "\n"
    )
    (HERE / "reference.json.gz").write_bytes(
        gzip.compress(
            json.dumps(
                {"paths": paths, "events": sets}, separators=(",", ":")
            ).encode(),
            mtime=0,
        )
    )
    print(comp, diag)
    for k, v in accounts.items():
        print(
            k,
            round(v["end"]),
            round(v["cagr"] * 100, 2),
            round(v["dd"] * 100, 2),
            v["excess"],
            v["months"],
            round(v["keep"], 5),
            round(v["change"]),
        )


if __name__ == "__main__":
    main()
