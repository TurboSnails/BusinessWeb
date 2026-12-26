"""Long-only drift signals. Calendar positions are planned, marks reflect actual closes."""

import csv
import gzip
import json
from datetime import date
from pathlib import Path

import numpy as np
from scipy.stats import spearmanr

HERE = Path(__file__).resolve().parent
DATA = HERE.parent / "short-term-bond-end-2026-12-25/data"
FUNDS = ("SPY", "IEF")
FEE = 0.0005
CAPITAL = 100000.0
RULES = ["MF", "MR", "QF", "QR"]
CLOSED = ["2012-10-29", "2012-10-30"]


def read(k):
    return json.loads(gzip.decompress((DATA / (k + ".json.gz")).read_bytes()))


def dump(file, obj):
    (HERE / file).write_text(
        json.dumps(obj, ensure_ascii=False, indent=2, allow_nan=False) + "\n"
    )


def save(file, rows):
    with (HERE / file).open("w", newline="") as stream:
        w = csv.DictWriter(stream, list(rows[0]), lineterminator="\n")
        w.writeheader()
        w.writerows(rows)


def inputs():
    days = [d for d in read("calendar")["days"]["XNYS"] if d >= "2002-08-30"]
    assert days == sorted(set(days)) and not set(days) & set(CLOSED)
    plan = sorted(days + CLOSED)
    quotes = {}
    stats = {}
    for k in FUNDS:
        data = read(k)
        vendor = dict(data["events"]["dividends"])
        cash = (
            json.loads((HERE / "spy.json").read_text())["cash"]
            if k == "SPY"
            else read("cash")[k]["div"]
        )
        assert not data["events"].get("splits") and not data["events"].get(
            "capitalGains"
        )
        assert not [d for d in cash if d >= days[0] and d not in days]
        assert not [
            d
            for d, x in data["rows"].items()
            if d >= days[0] and x[4] and d not in days
        ]
        quotes[k] = {}
        for d in days:
            op, c, h, l, v, _ = data["rows"][d]
            assert v > 0 and 0 < l <= min(op, c) <= max(op, c) <= h
            quotes[k][d] = (op, c, v, cash.get(d, 0))
        stats[k] = {
            "days": len(days),
            "cash": sum(d in cash for d in days),
            "vendor_difference": sum(
                abs(cash.get(d, 0) - vendor.get(d, 0)) > 0.002 for d in days
            ),
        }
    return plan, days, quotes, stats


def paid(q, ds, i, j):
    return sum(q[d][3] for d in ds[i + 1 : j + 1] if d in q)


def signal(q, ds, i, j):
    if any(ds[i] not in q[k] or ds[j] not in q[k] for k in FUNDS):
        return None, None, None
    x, y = [(q[k][ds[j]][1] + paid(q[k], ds, i, j)) / q[k][ds[i]][1] for k in FUNDS]
    return x - 1, y - 1, 0.24 * (x - y) / (0.6 * x + 0.4 * y)


def pick(weight, reverse):
    if weight is None or weight == 0:
        return ""
    return "SPY" if (weight > 0) == reverse else "IEF"


def trade(q, ds, i, j):
    if ds[i] not in q:
        return None
    while ds[j] not in q:
        j += 1
    a = q[ds[i]][0]
    b = q[ds[j]][1]
    div = paid(q, ds, i, j)
    return {"buy": a, "sell": b, "cash": div, "end": ds[j], "gross": (b + div) / a - 1}


def value(t, fee):
    if t is None:
        return 0.0
    return (t["sell"] * (1 - fee) + t["cash"]) / (t["buy"] * (1 + fee)) - 1


def event(k, ds, q, i, t, offset, delay):
    t -= offset
    s = t - 2
    if ds[s] == "2012-10-29":
        s -= 1
        assert ds[s] == "2012-10-26"
    reverse = k[1] == "R"
    b = t + (1 if reverse else -1) + delay
    e = b + 1
    x, y, weight = signal(q, ds, i, s)
    selected = pick(weight, reverse)
    both = [trade(q[u], ds, b, e) for u in FUNDS] if selected else [None, None]
    idx = int(selected == "IEF")
    own = both[idx]
    other = both[1 - idx]
    a, a_net = [
        sum(w * value(h, fee) for w, h in zip([0.6, 0.4], both, strict=True))
        for fee in (0, FEE)
    ]
    return {
        "rule": k,
        "period": ds[t + offset][:7],
        "offset": offset,
        "delay": delay,
        "anchor": ds[i],
        "signal": ds[s],
        "SPY": x,
        "IEF": y,
        "drift": weight,
        "choice": selected,
        "entry": ds[b],
        "due": ds[e],
        "exit": own["end"] if own else "",
        "buy": own["buy"] if own else None,
        "sell": own["sell"] if own else None,
        "cash": own["cash"] if own else None,
        "gross": value(own, 0),
        "net": value(own, FEE),
        "double": value(own, 2 * FEE),
        "A": a,
        "B": value(other, 0),
        "A_net": a_net,
        "B_net": value(other, FEE),
        "stock": value(both[0], 0),
        "bond": value(both[1], 0),
    }


def periods(k, ds):
    ends = {d[:7]: i for i, d in enumerate(ds)}
    months = sorted(ends)
    step = 1 if k[0] == "M" else 3
    for n, m in enumerate(months):
        if m < "2002-09" or m > "2026-10":
            continue
        if step == 3 and (m < "2002-12" or int(m[-2:]) % 3):
            continue
        yield ends[months[n - step]], ends[m]


def grid(k, ds, q):
    rows = []
    for i, t in periods(k, ds):
        for delay in (0, 1):
            a, b = [event(k, ds, q, i, t, j, delay) for j in [0, 5]]
            a.update(C=b["gross"], C_net=b["net"])
            b.update(C=None, C_net=None)
            rows.extend([a, b])
    return rows


def account(rows, days, q, fee):
    cash = peak = CAPITAL
    dd = 0.0
    pending = {r["entry"]: r for r in rows if r["exit"]}
    pos = None
    orders = []
    path = []
    for d in days:
        mark = 0.0
        if d in pending:
            assert pos is None
            r = pending[d]
            code = r["choice"]
            n = int(cash // (r["buy"] * (1 + fee)))
            cost = n * r["buy"] * (1 + fee)
            cash -= cost
            assert n > 0 and cash >= 0
            pos = r, n, cost
        if pos is not None:
            r, n, cost = pos
            code = r["choice"]
            c = q[code][d][1]
            if d > r["entry"]:
                cash += n * q[code][d][3]
            if r["exit"] == d:
                cash += n * c * (1 - fee)
                pnl = n * (r["sell"] * (1 - fee) + r["cash"]) - cost
                orders.append(
                    {
                        "period": r["period"],
                        "code": code,
                        "qty": n,
                        "paid": cost,
                        "pnl": pnl,
                        "max_share": max(n / q[code][t][2] for t in (r["entry"], d)),
                    }
                )
                pos = None
            else:
                mark = n * c
        nav = cash + mark
        peak = max(peak, nav)
        dd = min(dd, nav / peak - 1)
        path.append([d, cash, mark, nav])
    assert (
        pos is None
        and len(orders) == len(pending)
        and abs(sum(x["pnl"] for x in orders) + CAPITAL - cash) < 1e-5
    )
    years = (date.fromisoformat(days[-1]) - date.fromisoformat(days[0])).days / 365.25
    result = {
        "n": len(orders),
        "profit": cash - CAPITAL,
        "cagr": (cash / CAPITAL) ** (1 / years) - 1,
        "dd": dd,
        "max_share": max(o["max_share"] for o in orders),
    }
    return result, orders, path


def infer(v, block):
    n = len(v)
    delta = v - v.mean()
    se = np.linalg.norm(np.convolve(delta, np.ones(block))) / (np.sqrt(block) * n)
    rng = np.random.default_rng(249)
    js = rng.integers(n, size=(19999, (n + block - 1) // block))

    def sums(size):
        c = np.r_[0, np.cumsum(np.r_[delta, delta[:size]])]
        return c[size : n + size] - c[:n]

    total = (
        sums(block)[js[:, :-1]].sum(axis=1)
        + sums(n - (js.shape[1] - 1) * block)[js[:, -1]]
    )
    boot = total / n
    return {
        "diff": v.mean(),
        "t": v.mean() / se,
        "p": float((1 + np.sum(boot >= v.mean())) / 20000),
        "ci": np.quantile(boot + v.mean(), [0.025, 0.975]).tolist(),
    }


def stats(k, rows, days, q):
    main = [r for r in rows if not r["offset"] and not r["delay"]]
    late = [r for r in rows if not r["offset"] and r["delay"]]

    def col(x, rs=main):
        return np.array([r[x] for r in rs])

    masks = {
        "early": col("period") < "2015",
        "later": col("period") >= "2015",
        "published": col("period") >= "2025-04",
        "SPY": col("choice") == "SPY",
        "IEF": col("choice") == "IEF",
    }
    dates = sorted({d[:4] for d in col("period")})
    net = col("net")
    res = {
        "n": len(main),
        "gross": col("gross").mean(),
        "net": net.mean(),
        "win": (net > 0).mean(),
        "worst": net.min(),
        "median": np.median(net),
        "double": col("double").mean(),
        "delay": col("net", late).mean(),
        "rank_corr": float(
            spearmanr(abs(col("drift")), col("gross") - col("B")).statistic
        ),
        "groups": {
            s: {"n": int(m.sum()), "net": net[m].mean()} for s, m in masks.items()
        },
        "years": {
            y: {
                field: float(
                    np.mean(
                        [
                            r["net"] - (r[field] if field != "net" else 0)
                            for r in main
                            if r["period"].startswith(y)
                        ]
                    )
                )
                for field in ["net", "A", "B", "C"]
            }
            for y in dates
        },
    }
    for g in "ABC":
        diff = net - col(g)
        r = infer(diff, 7 if k.startswith("M") else 3)
        r.update(
            ctrl=col(g).mean(),
            trim=np.sort(diff)[:-10].mean(),
            same=(net - col(g + "_net")).mean(),
            double=(col("double") - col(g)).mean(),
            delay=(col("net", late) - col(g, late)).mean(),
            **{s: diff[m].mean() for s, m in masks.items()},
        )
        aim = col("period") == "2012-10"
        r["skip_oct"] = np.where(aim, 0, diff).mean()
        r["no_signal"] = np.where(aim, -col(g) if g == "C" else 0, diff).mean()
        r["no_signal_late"] = np.where(
            aim, -col(g, late) if g == "C" else 0, col("net", late) - col(g, late)
        ).mean()
        res[g] = r
    res["p"] = max(res[g]["p"] for g in "ABC")
    books = {}
    for label, group, fee in [
        ("main", main, FEE),
        ("late", late, FEE),
        ("double", main, 2 * FEE),
    ]:
        res[label + "_book"], orders, path = account(group, days, q, fee)
        books[label] = {"orders": orders, "path": path}
    return res, books


def adjust(results):
    prev = 0
    for i, r in enumerate(sorted(results.values(), key=lambda x: x["p"])):
        prev = min(1.0, max(prev, (len(results) - i) * r["p"]))
        r["holm"] = prev
        errors = []
        if r["n"] < 80 or r["main_book"]["n"] / r["n"] < 0.95:
            errors.append("sample")
        if r["net"] <= 0 or r["main_book"]["profit"] <= 0:
            errors.append("profit")
        if prev > 0.05:
            errors.append("holm")
        for g in "ABC":
            if r[g]["diff"] < 0.001 or r[g]["t"] < 3:
                errors.append(g)
            for j in ["early", "later", "SPY", "IEF", "trim", "double", "delay"]:
                if r[g][j] <= 0:
                    errors.append(g + "_" + j)
        r["failures"] = errors
        r["watch"] = not errors


def main():
    ds, days, q, meta = inputs()
    data = {}
    books = {}
    rows = []
    for k in RULES:
        x = grid(k, ds, q)
        rows.extend(x)
        data[k], books[k] = stats(k, x, days, q)
    adjust(data)
    save("trades.csv", rows)
    dump("results.json", data)
    dump("checks.json", meta)
    (HERE / "books.json.gz").write_bytes(
        gzip.compress(
            json.dumps(books, separators=(",", ":"), allow_nan=False).encode(), mtime=0
        )
    )
    for k, r in data.items():
        print(
            k,
            r["n"],
            r["watch"],
            r["net"],
            [(s, round(10000 * r[s]["diff"], 1), round(r[s]["t"], 2)) for s in "ABC"],
            r["holm"],
            r["main_book"],
        )


if __name__ == "__main__":
    main()
