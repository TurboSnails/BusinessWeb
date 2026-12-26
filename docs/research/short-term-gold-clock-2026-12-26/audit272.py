"""Independent signal/price replay and timing attribution. No imports from gold272."""

import csv
import gzip
import json
import math
from decimal import Decimal as D
from pathlib import Path
from statistics import mean

import numpy as np

ROOT = Path(__file__).resolve().parent
TWINS = ROOT.parent / "short-term-twins-2026-12-25"


def read(p):
    return json.loads(gzip.decompress(p.read_bytes()))


def gain(a, b, cost=3):
    return 10000 * (b / a * (10000 - cost) / (10000 + cost) - 1)


def replay(rows, label, how):
    cash = 1_000_000
    exit_day = ""
    peak = cash
    dd = 0
    n = 0
    for i, r in enumerate(rows):
        if r["label"] != label or r["trade"] <= exit_day:
            continue
        k = math.floor(cash / (r["ref"] / 10 * 1.1 * 1.0003))
        if not k or r["open"] * 1000 >= 1095 * r["ref"] or not r["lots"]:
            continue
        exit_price = r["close"]
        exit_day = r["trade"]
        if r["close"] * 1000 <= 905 * r["ref"]:
            if how == "stress":
                exit_price = 0
            if how == "delay":
                exit_price = rows[i + 1]["open"]
                exit_day = rows[i + 1]["trade"]
                assert exit_price > 0.905 * r["close"]
                marked = cash + k / 10 * (r["close"] - r["open"] * 1.0003)
                peak = max(peak, marked)
                dd = min(dd, marked / peak - 1)
        n += 1
        cash += k / 10 * (exit_price * 0.9997 - r["open"] * 1.0003)
        peak = max(peak, cash)
        dd = min(dd, cash / peak - 1)
        if how == "stress":
            assert abs(cash - r["balance"]) < 1e-5 and 100 * k == r["units"]
    return {"trades": n, "ending": cash, "dd": dd}


def interval(data):
    sample, control = data
    m = np.nanmean(sample)
    a = np.nan_to_num(sample - m) / np.isfinite(sample).sum()
    b = np.nan_to_num(control - np.nanmean(control)) / np.isfinite(control).sum()
    out = []
    for effect, influence in [(m, a), (m - np.nanmean(control), a - b)]:
        se = np.linalg.norm(np.convolve(influence, np.ones(11))) / math.sqrt(11)
        out.append(
            {
                "mean": effect,
                "t": effect / se,
                "ci": [effect - 1.96 * se, effect + 1.96 * se],
            }
        )
    return out


def regression(rows, field):
    x = np.array([[1, r["x"]] if r["label"] else [0, 0] for r in rows])
    y = np.array([r[field] if r["label"] else 0 for r in rows])
    w = np.linalg.pinv(x)
    beta = w @ y
    se = np.linalg.norm(np.convolve((y - x @ beta) * w[1], np.ones(11))) / math.sqrt(11)
    return [beta[1], beta[1] - 1.96 * se, beta[1] + 1.96 * se]


def verify():
    rows_by_code = read(ROOT / "panel.json.gz")
    stats = json.loads((ROOT / "results.json").read_text())
    original = read(TWINS / "prices.json.gz")
    mirror = read(TWINS / "mirror.json.gz")
    hourly = read(ROOT / "sina.json.gz")
    with (ROOT / "sge.csv").open() as f:
        signals = {d: D(b) / D(a) for d, a, b in list(csv.reader(f))[1:] if b}
    results = {}
    for code, rows in rows_by_code.items():
        daymap = {
            d: tuple(round(D(z) * 1000) for z in p[:2])
            for d, *p in original[code]["rows"]
        }
        missing = {"2026-04-14", "2026-04-15"} if code == "518800" else set()
        cal = [
            t[0]
            for t in original["510300"]["rows"]
            if "2019-09-16" <= t[0] <= "2026-11-27"
        ]
        assert len(rows) + 1 == len(cal)
        for i, r in enumerate(rows):
            d, t = cal[i : i + 2]
            assert [d, t] == [r["day"], r["trade"]]
            expected = None
            if t not in missing and d in signals:
                z = signals[d]
                expected = "D" if z <= D(".999") else "U" if z >= D("1.001") else "N"
                assert abs(float(z - 1) * 10000 - r["x"]) < 1e-7
            assert r["label"] == expected
            o, c = daymap[t]
            assert (o, c, daymap[d][1]) == (r["open"], r["close"], r["ref"])
            assert (
                abs(
                    r["gap"]
                    + r["observed"]
                    + r["gap"] * r["observed"] / 1e4
                    - r["total"]
                )
                < 1e-7
            )
            assert r["status"] != "miss"
            g = gain(o, c)
            assert abs(r["net"] - (-10000 if c * 1000 <= 905 * r["ref"] else g)) < 1e-7
            r["priceNet"] = g
            r["priceDouble"] = gain(o, c, 6)
            if "latePrice" in r:
                h = hourly[code][t]["11:30:00"]
                assert h[0] == r["latePrice"]
                r["latePriceNet"] = gain(r["latePrice"], c)
            if r["status"] == "blocked":
                r["post"] = gain(o, rows[i + 1]["open"])
            else:
                r["post"] = g
            alt = mirror[code]["rows"].get(t)
            if alt:
                r["mirror"] = gain(*map(float, alt))
        for field, key in [("gap", "gap"), ("observed", "intraday")]:
            rec = stats["diagnostics"][code][key]
            assert np.allclose(
                regression(rows, field), [rec["slope"], *rec["ci"]], atol=1e-8
            )
        n = [r for r in rows if r["label"] == "N"]
        for label in ["U", "D"]:
            a = [r for r in rows if r["label"] == label]
            key = code + label
            primary = stats["rules"][key]
            assert len(a) == primary["n"] and not primary["watch"]
            books = {
                how: replay(rows, label, how) for how in ("stress", "close", "delay")
            }
            assert abs(books["stress"]["ending"] - primary["book"]["ending"]) < 1e-5
            for attr, ctrl in [("net", "gross"), ("priceNet", "observed")]:
                arr = np.array(
                    [
                        [
                            r[attr] if r["label"] == label else np.nan,
                            r[ctrl] if r["label"] == "N" else np.nan,
                        ]
                        for r in rows
                    ]
                )
                effects = interval(arr.T)
                if attr == "net":
                    for q, k in zip(effects, ["main", "excess"], strict=True):
                        assert abs(q["t"] - primary[k]["t"]) < 1e-8
            use = [r for r in a if "mirror" in r]
            compare = {
                k: mean(r[k] for r in a if k in r)
                for k in (
                    "priceNet",
                    "priceDouble",
                    "observed",
                    "latePriceNet",
                    "post",
                    "gap",
                    "total",
                    "mirror",
                )
            }
            annual = {}
            for year in sorted({r["trade"][:4] for r in a}):
                v = [r["priceNet"] for r in a if r["trade"].startswith(year)]
                annual[year] = {"n": len(v), "mean": mean(v)}
            results[key] = {
                "effects": effects,
                "means": compare,
                "books": books,
                "annual": annual,
                "mirrorN": len(use),
                "lateN": sum("latePrice" in r for r in a),
                "trim": mean(sorted(r["priceNet"] for r in a)[:-10]),
                "wins": sum(r["priceNet"] > 0 for r in a),
                "blocked": [
                    {
                        **{
                            k: r[k]
                            for k in (
                                "trade",
                                "ref",
                                "open",
                                "close",
                                "low",
                                "priceNet",
                                "post",
                            )
                        },
                        "floor": (r["ref"] * 9 + 5) // 10,
                    }
                    for r in a
                    if r["status"] == "blocked"
                ],
                "neutral": mean(r["observed"] for r in n),
            }
    return results


if __name__ == "__main__":
    audit = verify()
    (ROOT / "audit.json").write_text(
        json.dumps(audit, indent=1, allow_nan=False) + "\n"
    )
    for k, r in audit.items():
        print(k, [round(v, 3) for v in r["means"].values()], r["books"])
