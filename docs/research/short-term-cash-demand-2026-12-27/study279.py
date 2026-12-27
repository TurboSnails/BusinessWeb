"""L-279. All returns and differences reported in basis points."""

import gzip
import hashlib
import json
import sys
from collections import defaultdict

import numpy as np
import pandas as pd

from source279 import HERE, SYMS

sys.path.insert(0, str(HERE.parent / "short-term-dispersion-2026-12-25"))
from l170_dispersion import RAW, quotes

RULES = [key + rule for key in "MH" for rule in ["top", "omit", "low"]]
FEE = 0.0005
N = 19999


def calendar(dates):
    cal = json.loads(
        gzip.decompress(
            (
                HERE.parent / "short-term-bond-end-2026-12-25/data/calendar.json.gz"
            ).read_bytes()
        )
    )["days"]["XNYS"]
    assert [d for d in cal if d <= "2026-11-25"] == [d for d in dates if d >= "2002"]
    grid = sorted([*dates, "2012-10-29", "2012-10-30"])
    months = {d[:7]: i for i, d in enumerate(grid)}
    pos = {d: i for i, d in enumerate(dates)}
    result = []
    for mon, t in months.items():
        if not "2002-01" <= mon <= "2026-10":
            continue
        m = pd.Period(mon, "M")
        ends = [pos[grid[months[str(m - k)]]] for k in [13, 2, 1]]
        pts = [pos[grid[t + j]] for j in [-16, -10, -4, 2]]
        assert all(
            grid[t + j + 1] == dates[p + 1] for j, p in zip([-16, -10, -4, 2], pts)
        )
        result.append((mon, ends, pts))
    assert len(result) == 298
    return result


def data():
    inp = json.loads(gzip.decompress((HERE / "inputs.json.gz").read_bytes()))
    manifest = json.loads((RAW / "MANIFEST.json").read_text())["sha256"]
    qs = []
    for k in SYMS:
        file = RAW / (k + "_yahoo_chart.json")
        raw = file.read_bytes()
        assert hashlib.sha256(raw).hexdigest() == manifest[file.name]
        q = quotes(json.loads(raw), k)
        if qs:
            assert qs[0].index.equals(q.index)
        qs.append(q)
    dates = list(qs[0].index.strftime("%Y-%m-%d"))
    book = {
        key: np.column_stack([q[key].to_numpy() for q in qs])
        for key in ["open", "close", "volume", "adj", "adj_open"]
    }
    d = np.array(dates)
    mult = np.ones_like(book["close"])
    shares = np.ones_like(mult)
    cash = np.zeros_like(mult)
    payable = defaultdict(list)
    for j, k in enumerate(SYMS):
        if k in ["XLB", "XLE", "XLK", "XLU", "XLY"]:
            mult[d < "2025-12-05", j] = 2
            shares[d >= "2025-12-05", j] = 2
        if k == "XLF":
            mult[d < "2016-09-19", j] = 1.231
        for ex, (val, pay) in inp["cash"][k].items():
            if val <= 0:
                continue
            if k == "XLF" and ex == "2016-09-19":
                val = 4.5292
            i = dates.index(ex)
            cash[i, j] = val
            payable[i].append([j, val, pay])
    book["highBase"] = book["close"].copy()
    for k in ["open", "close"]:
        book[k] *= mult
    book["volume"] /= mult
    book.update(shares=shares, cash=cash, pay=payable)
    factors = np.ones_like(mult)
    factors[1:] = (
        (book["close"][1:] + cash[1:]) * shares[1:] / (book["close"][:-1] * shares[:-1])
    )
    book["wealth"] = factors.cumprod(0)
    book["cashCum"] = (cash * shares).cumsum(0)
    assert book["volume"][dates.index("2002-01-02") :].min() > 0
    return dates, book, inp


def orders(score, style):
    s = np.argsort(score, kind="stable")
    return {"top": s[-2:], "omit": s[2:], "low": s[:2]}[style]


def ranking(book, ends, method, yahoo):
    base, stop, last = ends
    if method == "M":
        level = book["adj" if yahoo else "wealth"]
        return level[stop] / level[base]
    px = book["highBase"]
    return px[last] / px[last - 251 : last + 1].max(0)


def calc(book, i, j, mode):
    if mode == "yahoo":
        return book["adj"][j] / book["adj"][i], np.zeros(len(SYMS))
    px = book["open" if mode == "late" else "close"]
    units = book["shares"]
    scale = px[i] * units[i]
    return px[j] * units[j] / scale, (book["cashCum"][j] - book["cashCum"][i]) / scale


def returns(q, fee):
    p, c = q
    return 1e4 * ((p * (1 - fee) + c) / (1 + fee) - 1)


def metric(q, ctrl, ids, fee):
    g = returns(q, 0)
    net = returns(q, fee)[ids].mean()
    ref = returns(ctrl, 0)
    a = net - g.mean()
    return [
        net,
        a,
        a - (ref[ids].mean() - ref.mean()),
        net - returns(q, fee).mean(),
        g[ids].mean(),
        g.mean(),
    ]


def paired(book, points, mode, ids, rebound):
    h = 2 if rebound else 1
    c, i, j, k = [p + int(mode == "late") for p in points]
    start, end = (j, k) if h == 2 else (i, j)
    return metric(
        calc(book, start, end, mode),
        calc(book, c, i, mode),
        ids,
        0.001 if mode == "double" else FEE,
    )


def stats(x):
    n = len(x)
    a = x.mean(0)
    u = (x - a) / n
    se = np.sqrt(
        (u * u).sum(0)
        + 2 * sum((1 - j / 7) * (u[j:] * u[:-j]).sum(0) for j in range(1, 7))
    )
    starts = np.random.default_rng(279).integers(n, size=(N, (n + 6) // 7))
    series = np.cumsum(np.concatenate((np.zeros_like(u[:1]), u, u[:7])), axis=0)
    w = (n - 1) % 7 + 1
    z = (
        (series[starts[:, :-1] + 7] - series[starts[:, :-1]]).sum(1)
        + series[starts[:, -1] + w]
        - series[starts[:, -1]]
    )
    return {
        "n": n,
        "mean": a.tolist(),
        "t": (a / se).tolist(),
        "ci": np.quantile(z + a, [0.025, 0.975], axis=0).T.tolist(),
        "p": ((1 + (z >= a - 1e-9).sum(0)) / (N + 1)).tolist(),
    }


def holm(p):
    h = {}
    for k in sorted(p, key=p.get):
        h[k] = min(1, max([p[k] * (len(p) - len(h)), *h.values()]))
    return h


def account(dates, book, events):
    cash = 100000.0
    xs = []
    pending = []
    legs = []
    peak = 100000
    part = 0
    dd = 0
    last = -1
    for row in events:
        start, end, ids = row["start"], row["end"], row["ids"]
        assert last < start < end
        last = end
        pending = [(d, m) for d, m in pending if d > dates[start]]
        available = cash - sum(m for d, m in pending)
        prices = book["close"]
        q = np.floor(available / len(ids) / (prices[start, ids] * (1 + FEE)))
        assert q.min() > 0
        orig = cash
        cash -= q @ prices[start, ids] * (1 + FEE)
        assert cash >= -1e-7
        part = max(part, (q / book["volume"][start, ids]).max())
        for i in range(start, end + 1):
            if i > start:
                q *= book["shares"][i, ids] / book["shares"][i - 1, ids]
                for code, val, pay in book["pay"].get(i, []):
                    if code in ids:
                        v = q[ids.index(code)] * val
                        cash += v
                        pending.append((pay, v))
            hold = q @ prices[i, ids]
            if i == end:
                cash += hold * (1 - FEE)
                hold = 0
                part = max(part, (q / book["volume"][end, ids]).max())
            v = cash + hold
            peak = max(peak, v)
            dd = min(dd, v / peak - 1)
            xs.append([dates[i], round(v, 6)])
        legs.append(
            [row["month"], q.astype(int).tolist(), cash - orig, cash, available]
        )
    years = (pd.Timestamp(xs[-1][0]) - pd.Timestamp(xs[0][0])).days / 365.25
    return {
        "end": cash,
        "cagr": (cash / 100000) ** (1 / years) - 1,
        "draw": dd,
        "part": part,
        "unpaid": int(sum(l[4] < l[3] - l[2] - 0.001 for l in legs)),
    }, {"nav": xs, "orders": legs}


def mechanism(fr):
    table = defaultdict(dict)
    for m, w, ds, rets in fr:
        assert ds[-1] <= "20231031"
        v = 1e4 * (np.prod(1 + np.array(rets) / 1e4, axis=0) - 1)
        table[m][w] = [v[-1] - v[0], v[-1] - v.mean(), v.mean() - v[0]]
    out = {}
    for key, months in [
        ("all", list(table)),
        ("early", [m for m in table if m < "2002"]),
        ("late", [m for m in table if m >= "2002"]),
    ]:
        s = {}
        for w in ["P", "C", "R", "PC"]:
            x = (
                np.array([table[m][w] for m in months if w in table[m]])
                if w != "PC"
                else np.array(
                    [
                        np.subtract(table[m]["P"], table[m]["C"])
                        for m in months
                        if "C" in table[m]
                    ]
                )
            )
            s[w] = stats(x)
        out[key] = s
    return out, table


def main():
    dates, b, inp = data()
    cal = calendar(dates)
    detail = {}
    totals = {}
    accounts = {}
    legs = {}
    for key in RULES:
        rows = []
        diag = []
        for month, ends, pts in cal:
            ids = orders(ranking(b, ends, key[0], False), key[1:]).tolist()
            yids = orders(ranking(b, ends, key[0], True), key[1:]).tolist()
            r = key[1:] == "low"
            row = {
                "month": month,
                "start": pts[1 + r],
                "end": pts[2 + r],
                "ids": ids,
                "yids": yids,
            }
            for mode in ["base", "double", "late", "yahoo"]:
                row[mode] = paired(b, pts, mode, yids if mode == "yahoo" else ids, r)
            rows.append(row)
            if r:
                strong = orders(ranking(b, ends, key[0], False), "top")
                pair = []
                for i, j in [
                    (pts[1], pts[2]),
                    (pts[2], pts[3]),
                    (pts[2] - 1, pts[2]),
                    (pts[2], pts[2] + 1),
                ]:
                    g = returns(calc(b, i, j, "base"), 0)
                    pair.append(
                        [
                            g[strong].mean() - g[ids].mean(),
                            g[strong].mean() - g.mean(),
                            g.mean() - g[ids].mean(),
                        ]
                    )
                diag.append(pair)
        if diag:
            seq = np.array(diag)
            ms = np.array([s["month"] for s in rows])
            legs[key[0]] = {
                k: {"n": int(mask.sum()), "mean": seq[mask].mean(0).tolist()}
                for k, mask in [
                    ("all", ms > "0"),
                    ("t3", ms < "2017-09"),
                    ("t2", (ms >= "2017-09") & (ms < "2024-06")),
                    ("t1", ms >= "2024-06"),
                ]
            }
        acct, accounts[key] = account(dates, b, rows)
        detail[key] = rows
        x = np.array([r["base"] for r in rows])
        u = x[:, 1:3]
        s = stats(u)
        masks = [
            np.array([r["month"] < "2015" for r in rows]),
            np.array([r["month"] >= "2015" for r in rows]),
            np.array([r["month"] != "2016-09" for r in rows]),
        ]
        checks = {
            mode: np.array([r[mode][1:3] for r in rows]).mean(0).tolist()
            for mode in ["double", "late", "yahoo"]
        }
        checks.update(
            trim=np.sort(u, axis=0)[:-10].mean(0).tolist(),
            early=u[masks[0]].mean(0).tolist(),
            lateEra=u[masks[1]].mean(0).tolist(),
            noSpecial=u[masks[2]].mean(0).tolist(),
        )
        s.update(
            net=x[:, 0].mean(),
            gross=x[:, 4].mean(),
            ref=x[:, 5].mean(),
            same=x[:, 3].mean(),
            wins=int((x[:, 0] > 0).sum()),
            checks=checks,
            account=acct,
            diff=sum(set(r["ids"]) != set(r["yids"]) for r in rows),
        )
        totals[key] = s
    adj = holm({k: max(s["p"]) for k, s in totals.items()})
    for k, s in totals.items():
        s["holm"] = adj[k]
        s["watch"] = bool(
            s["n"] >= 240
            and s["net"] > 0
            and min(s["mean"]) >= 10
            and min(s["t"]) >= 3
            and adj[k] <= 0.05
            and min(min(v) for m, v in s["checks"].items() if m != "noSpecial") > 0
            and s["account"]["end"] > 100000
        )
        print(
            k,
            round(s["net"], 2),
            np.round(s["mean"], 2),
            np.round(s["t"], 2),
            s["holm"],
            s["diff"],
            s["watch"],
        )
    kf, kt = mechanism(inp["french"])
    print("Mechanism", [(k, np.round(s["mean"], 2)) for k, s in kf["all"].items()])
    (HERE / "results.json").write_text(
        json.dumps(
            {"etf": totals, "groups": kf, "legs": legs}, indent=2, allow_nan=False
        )
        + "\n"
    )
    (HERE / "windows.json.gz").write_bytes(
        gzip.compress(
            json.dumps(
                {"dates": dates, "events": detail, "accounts": accounts, "groups": kt},
                separators=(",", ":"),
                allow_nan=False,
            ).encode(),
            mtime=0,
        )
    )


if __name__ == "__main__":
    main()
