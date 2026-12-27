"""Separate recomputation from exchange contract rows, dividend files and index ratios."""

import csv
import gzip
import json
from decimal import ROUND_HALF_UP, Decimal
from pathlib import Path
from statistics import mean

import numpy as np
import pandas as pd

HERE = Path(__file__).parent.resolve()
ROOT = HERE.parent
NAMES = {
    "IH": ("000016", "510050", 300),
    "IF": ("000300", "510300", 300),
    "IC": ("000905", "510500", 200),
    "IM": ("000852", "512100", 200),
}


def load(path):
    return json.loads(
        gzip.decompress(path.read_bytes())
        if path.suffix == ".gz"
        else path.read_bytes()
    )


def sim(x):
    z = np.array(x)
    n = len(z)
    blocks = np.random.default_rng(278).integers(0, n, size=(19999, (n + 6) // 7))
    draws = ((blocks[:, :, None] + np.arange(7)) % n).reshape(len(blocks), -1)[:, :n]
    freq = (1 + (z[draws].mean(1) >= 2 * z.mean() - 1e-10).sum()) / 20000
    residual = z - z.mean()
    # Bartlett kernel via rolling sums padded on both ends.
    vol = np.linalg.norm(np.convolve(residual, np.ones(7))) / (7**0.5 * n)
    return float(freq), z.mean() / vol


def charges(px, m):
    return (
        int((Decimal(str(px)) * m / 100).quantize(Decimal(1), rounding=ROUND_HALF_UP))
        / 100
        + 0.4 * m
    )


def compare(c, month, r, src):
    t, f, tr, etfs, divs, cal, raw = src
    idx, etf, m = NAMES[c]
    days = cal[month]
    sig, buy, sell = days[0], days[1], days[-2]
    assert list(days) == r["dates"]
    a, b = [d[:4] + "-" + d[4:6] + "-" + d[6:] for d in (buy, sell)]
    old = etfs[etf]
    assert (
        old["bars"][a][:4] == t[etf][buy][:4] and old["bars"][b][:4] == t[etf][sell][:4]
    )
    assert t[etf][sig][:4] == old["bars"][sig[:4] + "-" + sig[4:6] + "-" + sig[6:]][:4]
    ind = t[idx]
    q = f.loc[c + month]
    denom = ind[sig][1] * m
    assert abs(r["nominal"] - denom) < 2
    assert bool(q.loc[sig, "close"] / ind[sig][1] <= 0.997) == r["flagged"]
    # The primary source has three decimals. Bound rounding, then match exact sizing.
    est = int(denom / t[etf][sig][1] / 100) * 100
    precise = Decimal(str(raw[idx][sig][1])) * m
    assert abs(float(precise) - r["nominal"]) < 1e-7
    shares = int(precise / Decimal(str(t[etf][sig][1])) / 100) * 100
    assert (
        r["status"] == "ok" and shares == r["n"] == r["n1"] and abs(est - shares) <= 100
    )
    div = sum(d["cash"] for d in divs if d["code"] == etf and a < d["ex"] <= b)
    assert abs(div * shares - r["income"]) < 1e-6
    nav = old["nav"]
    factor = (tr["H" + idx[1:]][b] / tr["H" + idx[1:]][a]) / (
        ind[sell][1] / ind[buy][1]
    )
    out = {}
    for j, k in enumerate(["open", "close"]):
        x, y = [q.loc[d, k] for d in (buy, sell)]
        cost = charges(x, m) + charges(y, m)
        u, v = old["bars"][a][j], old["bars"][b][j]
        ret = shares * (v - u + div)
        fc = (u + v) * shares * 0.0008
        gross = (y - x) * m
        delta = gross - ret - cost - fc
        assert abs(delta - r["net" if not j else "close"]) < 1e-6
        scale = 10000 / float(precise)
        stock = (ind[sell][j] - ind[buy][j]) * m
        dist = ind[sell][j] * m * (factor - 1)
        out[k] = {
            "basis": gross - stock,
            "dist": dist,
            "post": gross - stock - dist,
            "net": delta,
            "ff": cost,
            "ef": fc,
        }
        if j:
            fund = (nav[b] - nav[a] + div) * shares
            out[k].update(residual=stock + dist - fund, pricing=fund - ret)
            assert (
                abs(
                    (gross - stock)
                    - dist
                    + (stock + dist - fund)
                    + (fund - ret)
                    - fc
                    - cost
                    - delta
                )
                < 1e-6
            )
        out[k] = {field: value * scale for field, value in out[k].items()}
    return dict(month=month, flag=r["flagged"], rounding=est - shares, **out)


def subset(rows, z):
    n = len(rows)
    if not n:
        return {}
    report = {
        "count": n,
        "futureLoss": sum(v["future"] < 0 for v in rows),
        "newWin": sum(v["new"] > 0 for v in rows),
        "newWinLoss": sum(v["new"] > 0 and v["future"] < 0 for v in rows),
        "negativeDist": sum(g["open"]["dist"] < -0.1 for g in z),
    }
    for k in ("open", "close"):
        report[k] = {key: mean(v[k][key] for v in z) for key in z[0][k]}
    report["breakeven"] = 8 * report["open"]["net"] / report["open"]["ef"] + 8
    for key in ("free", "hold", "future", "new", "net", "signal", "entry", "left"):
        report[key] = mean(r[key] * 1e4 / r["nominal"] for r in rows)
    return report


def main():
    market = load(HERE / "market.json.gz")
    t = market["tencent"]
    f = (
        pd.read_csv(
            ROOT / "short-term-roll-2026-12-26/contracts.csv.gz", dtype={"day": str}
        )
        .set_index(["code", "day"])
        .sort_index()
    )
    df = load(ROOT / "etf-volume-2026-11-25/inputs.json")["targets"]
    tr = {c: {d: x for d, x, _ in y["rows"]} for c, y in df.items()}
    etfs = load(ROOT / "short-term-etf-dividend-2026-12-25/quotes.json.gz")
    divs = load(ROOT / "short-term-etf-dividend-2026-12-25/actions.json.gz")
    calendar = sorted(t["000016"])
    cal = {}
    with (ROOT / "short-term-expiry-2026-12-25/cffex.csv").open() as g:
        for v in csv.DictReader(g):
            if v["yymm"] < "1811":
                continue
            i = calendar.index(v["expiry"].replace("-", ""))
            cal[v["yymm"]] = calendar[i - 7 : i + 1]
    src = t, f, tr, etfs, divs, cal, market["sina"]
    base = load(HERE / "months.json")
    res = load(HERE / "results.json")["results"]
    summary = {}
    ledger = {}
    for c, rows in base.items():
        z = [compare(c, r["month"], r, src) for r in rows]
        ledger[c] = z
        for mode in "ABN":
            tag = c + mode
            idx = [
                i
                for i, r in enumerate(rows)
                if mode == "A" or r["flagged"] == (mode == "B")
            ]
            d = subset([rows[i] for i in idx], [z[i] for i in idx])
            summary[tag] = d
            if mode != "N":
                prob, stat = sim(
                    [v["open"]["net"] if i in idx else 0 for i, v in enumerate(z)]
                )
                assert prob == res[tag]["p"] and abs(stat - res[tag]["t"]) < 1e-8
            print(
                tag,
                d["count"],
                *[
                    round(d[k], 2)
                    for k in (
                        "net",
                        "breakeven",
                        "future",
                        "new",
                        "newWin",
                        "futureLoss",
                        "newWinLoss",
                        "negativeDist",
                    )
                ],
                round(d["open"]["dist"], 2),
                *[round(v, 2) for v in d["close"].values()],
            )
    print("rounding", sum(bool(q["rounding"]) for m in ledger.values() for q in m))
    (HERE / "audit.json").write_text(
        json.dumps({"summary": summary, "months": ledger}, indent=2, allow_nan=False)
        + "\n"
    )


if __name__ == "__main__":
    main()
