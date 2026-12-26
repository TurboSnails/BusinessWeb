"""L-267. CNY spread, fixed one-lot pairs. Cash in yuan. Dates in exchange time."""

import csv
import gzip
import hashlib
import itertools
import json
from datetime import date
from decimal import ROUND_HALF_UP, Decimal
from pathlib import Path
from statistics import mean, median

import numpy as np

ROOT = Path(__file__).resolve().parent
LAB = ROOT.parent
F = LAB / "short-term-futures-basis-2026-12-26/contracts.csv.gz"
E = LAB / "short-term-expiry-2026-12-25/cffex.csv"
EVENTS = LAB / "short-term-cny-cross-2026-12-25/results.json"
ETF = LAB / "etf-adjust-audit-2026-11-30/inputs-raw.json.gz"
CAP = 3000000
MULT = {"IC": 200, "IF": 300}
MODES = ["open", "double", "delay", "vwap", "close", "lateIC", "lateIF"]
WINDOWS = ["cny", "before", "after", "june", "sept"]


def fee(px, mult, stress=False):
    rate = Decimal("0.0002" if stress else "0.0001")
    broker = (Decimal(str(px)) * mult * rate).quantize(
        Decimal("0.01"), rounding=ROUND_HALF_UP
    )
    return float(broker) + mult * (0.8 if stress else 0.4)


def load():
    bars = {}
    with gzip.open(F, "rt") as f:
        for r in csv.DictReader(f):
            d, code = r.pop("day"), r.pop("code")
            assert code not in bars.setdefault(d, {})
            bars[d][code] = {k: float(v) for k, v in r.items()}
    days = sorted(bars)
    with E.open() as f:
        exp = {r["yymm"]: r["expiry"].replace("-", "") for r in csv.DictReader(f)}
    events = json.loads(EVENTS.read_text())["510500"]["rows"][2:]
    with gzip.open(ETF, "rt") as f:
        src = json.load(f)
    funds = {}
    for c in ["510500", "510300"]:
        dividends = {
            d["ex"].replace("-", ""): d["per10"] / 10
            for d in src["fhsp"][c]["dividends"]
        }
        funds[c] = {
            d.replace("-", ""): (o, dividends.get(d.replace("-", ""), 0))
            for d, o, *_ in src["kline"][c + "_fqt0"]
        }
    return bars, days, exp, events, funds


def positions(days, exp, event):
    start = days.index(event["start"].replace("-", "")) + 1
    assert days[start + 5] == event["end"].replace("-", "")
    assert days[start + 2] == event["last"].replace("-", "") and days[
        start + 3
    ] == event["resume"].replace("-", "")
    yr = days[start][2:4]
    march = yr + "03"
    distance = days.index(exp[march]) - start
    assert distance > 14

    def other(m):
        return (days.index(exp[yr + m]) - distance, yr + m)

    return {
        "cny": (start, march),
        "before": (start - 7, march),
        "after": (start + 7, march),
        "june": other("06"),
        "sept": other("09"),
    }


def leg(bars, days, idx, contract, mode):
    future = contract[:2]
    mult = MULT[future]
    side = 1 if future == "IC" else -1
    idx += int(mode in ("delay", "late" + future))
    w = days[idx : idx + 7]
    q = [bars[d][contract] for d in w]
    prev = bars[days[idx - 1]][contract]
    assert prev["volume"] >= 100
    for i, r in enumerate(q):
        assert (
            r["low"]
            <= min(r["open"], r["close"])
            <= max(r["open"], r["close"])
            <= r["high"]
        )
        assert r["pre_settle"] == (q[i - 1] if i else prev)["settle"]
        assert r["volume"] > 0

    def price(r):
        assert abs(r["open"] / r["pre_settle"] - 1) < 0.095
        if mode == "vwap":
            v = r["turnover"] * 10000 / (r["volume"] * mult)
            assert r["low"] <= v <= r["high"]
            return v
        return r["close" if mode == "close" else "open"]

    buy, sell = price(q[0]), price(q[-1])
    fees = [fee(v, mult, mode == "double") for v in [buy, sell]]
    gross = (sell - buy) * side * mult
    return {
        "contract": contract,
        "start": w[0],
        "end": w[-1],
        "entry": buy,
        "exit": sell,
        "preNotional": prev["settle"] * mult,
        "notional": buy * mult,
        "fees": fees,
        "gross": gross,
        "net": gross - sum(fees),
        "ret": sell / buy - 1,
        "volumes": [int(r["volume"]) for r in (prev, q[0], q[-1])],
        "twoTimes": [q[2]["close"], q[3]["open"]],
    }


def account(bars, days, legs, start):
    """Open-to-open daily settlement. No intraday offset of the two margins."""
    assert sum(z["preNotional"] for z in legs) * 0.5 <= start
    lo = days.index(legs[0]["start"])
    hi = days.index(legs[0]["end"])
    equity = start
    prev = [z["entry"] for z in legs]
    path = []
    for di in range(lo, hi + 1):
        d = days[di]
        margin = stress = settled = extreme = fees = 0
        for k, z in enumerate(legs):
            c = z["contract"]
            m = MULT[c[:2]]
            s = 1 if c.startswith("IC") else -1
            r = bars[d][c]
            mark = z["exit"] if di == hi else r["settle"]
            bad = mark if di == hi else r["low" if s == 1 else "high"]
            settled += (mark - prev[k]) * s * m
            extreme += (bad - prev[k]) * s * m
            fees += z["fees"][0] if di == lo else z["fees"][1] if di == hi else 0
            if di != hi:
                margin += mark * m * 0.5
                stress += bad * m * 0.5
            prev[k] = mark
        low = equity + extreme - fees
        equity += settled - fees
        path.append(
            {
                "day": d,
                "gross": settled,
                "fees": fees,
                "equity": equity,
                "margin": margin,
                "free": equity - margin,
                "fullGap": min(equity - 2 * margin, 0),
                "worstVsStart": low - start,
                "stressFree": low - stress,
            }
        )
    assert abs(equity - start - sum(z["net"] for z in legs)) < 1e-6
    return path


def explain(legs, funds, w, net):
    a, b = legs

    def etf(c):
        r = funds[c]
        return (r[w[-1]][0] + sum(r[d][1] for d in w[1:])) / r[w[0]][0] - 1

    spread = etf("510500") - etf("510300")
    diff = a["ret"] - b["ret"]
    one = a["notional"]
    pieces = {
        "style": one * spread,
        "deviation": one * (diff - spread),
        "mismatch": (one - b["notional"]) * b["ret"],
        "friction": -sum(sum(z["fees"]) for z in legs),
    }
    segments = [0.0, 0.0, 0.0]
    for z in legs:
        series = [z["entry"], *z["twoTimes"], z["exit"]]
        for j in range(3):
            segments[j] += (series[j + 1] - series[j]) * (200 if z is a else -300)
    assert (
        abs(sum(pieces.values()) - net) < 1e-6
        and abs(sum(segments) + pieces["friction"] - net) < 1e-6
    )
    return {
        "etf": spread,
        "fut": diff,
        "amountGap": one - b["notional"],
        "parts": pieces,
        "segments": segments,
    }


def drawdown(path):
    peak = path[0]
    dd = 0
    for v in path:
        peak = max(peak, v)
        dd = min(dd, v / peak - 1)
    return dd


def stats(rows):
    n = len(rows)
    rng = np.random.default_rng(267)
    signs = np.array(list(itertools.product([-1, 1], repeat=n)))
    samples = rng.integers(n, size=(49999, n))
    out = {}
    top = sorted(range(n), key=lambda i: rows[i]["net"], reverse=True)[:2]
    for name in ["net", "A", "B", "sameA", "sameB", "gross", "matched"]:
        a = np.array([r[name] for r in rows])
        p = float(np.mean(signs @ a >= a.sum() - 1e-6))
        out[name] = {
            "mean": float(a.mean()),
            "median": median(a),
            "win": int(sum(a > 0)),
            "min": float(min(a)),
            "early": float(a[:5].mean()),
            "recent": float(a[5:].mean()),
            "trim": float(np.delete(a, top).mean()),
            "p": p,
            "ci": np.quantile(a[samples].mean(1), [0.025, 0.975]).tolist(),
        }
    return out


def main():
    bars, days, exp, events, funds = load()
    assert len(events) == 11
    out = {
        "hash": {
            p.name: hashlib.sha256(p.read_bytes()).hexdigest()
            for p in [F, E, EVENTS, ETF]
        },
        "runs": {},
    }
    for mode in MODES:
        cash = CAP
        nav = [cash]
        rows = []
        for ev in events:
            items = {}
            for key, (idx, month) in positions(days, exp, ev).items():
                legs = [leg(bars, days, idx, c + month, mode) for c in MULT]
                assert sum(z["preNotional"] for z in legs) / 2 <= (
                    cash if key == "cny" else CAP
                )
                net = round(sum(z["net"] for z in legs), 6)
                items[key] = {
                    "legs": legs,
                    "gross": sum(z["gross"] for z in legs),
                    "net": net,
                }
                if mode == "open":
                    items[key]["path"] = account(
                        bars, days, legs, cash if key == "cny" else CAP
                    )
                    if key == "cny":
                        items[key].update(
                            explain(legs, funds, days[idx : idx + 7], net)
                        )
                        nav.extend(z["equity"] for z in items[key]["path"])
                        cash = nav[-1]
            main_pair = items["cny"]
            net = main_pair["net"]
            long, short = main_pair["legs"]
            row = {
                "year": int(ev["start"][:4]),
                "net": net,
                "windows": items,
                "gross": main_pair["gross"],
                "matched": long["notional"] * (long["ret"] - short["ret"])
                + net
                - main_pair["gross"],
            }
            for label, u, v in [("A", "before", "after"), ("B", "june", "sept")]:
                for prefix, field in [("", "gross"), ("same", "net")]:
                    row[prefix + label] = net - mean([items[u][field], items[v][field]])
            rows.append(row)
        out["runs"][mode] = {"rows": rows, "stats": stats(rows)}
        if mode == "open":
            w = [z["windows"]["cny"] for z in rows]
            path = [d for item in w for d in item["path"]]
            elapsed = (
                date.fromisoformat(path[-1]["day"]) - date.fromisoformat(path[0]["day"])
            ).days
            out["account"] = {
                "end": cash,
                "dd": drawdown(nav),
                "ret": cash / CAP - 1,
                "annual": (cash / CAP) ** (365.25 / elapsed) - 1,
                "peakMargin": max(d["margin"] for d in path),
                "lowestFree": min(d["free"] for d in path),
                "stressFree": min(d["stressFree"] for d in path),
                "worstVsStart": min(d["worstVsStart"] for d in path),
                "fullGap": min(d["fullGap"] for d in path),
                "parts": {k: mean(z["parts"][k] for z in w) for k in w[0]["parts"]},
                "segments": [mean(z["segments"][j] for z in w) for j in range(3)],
            }
    labels = ["net", "A", "B"]
    st = out["runs"]["open"]["stats"]
    p = max(st[k]["p"] for k in labels)
    out["p"] = p
    out["watch"] = bool(
        p <= 0.05
        and out["account"]["lowestFree"] >= 0
        and out["account"]["stressFree"] >= 0
        and all(st[k][m] > 0 for m in ["early", "recent", "trim"] for k in labels)
        and all(
            out["runs"][mode]["stats"][k]["mean"] > 0
            for mode in ["double", "delay"]
            for k in labels
        )
    )
    (ROOT / "results.json").write_text(
        json.dumps(out, ensure_ascii=False, indent=1, allow_nan=False) + "\n"
    )
    print(out["account"], out["p"], out["watch"])
    for mode, q in out["runs"].items():
        print(mode, [round(q["stats"][k]["mean"], 1) for k in labels])


if __name__ == "__main__":
    main()
