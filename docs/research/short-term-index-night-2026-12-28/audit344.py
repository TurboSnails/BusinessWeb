"""Independent cash reconciliation and delayed execution stress for L-344."""

import csv
import gzip
import hashlib
import json
import math
import subprocess
import sys
from decimal import ROUND_CEILING, ROUND_HALF_UP
from decimal import Decimal as D
from pathlib import Path

import pandas as pd
from fetch344 import SYMBOLS, A, P
from study278 import ACT, FUNDS, FUT

HOURS = A / "short-term-etf-intraday-2026-12-25/bars.json.gz"


def read(path):
    return json.loads(gzip.decompress(path.read_bytes()))


def snapshot(cache, fut):
    extra = {}
    src = {}
    for _, code, _ in SYMBOLS.values():
        if code == "512100":
            continue
        url = f"https://huggingface.co/datasets/neigezhu/china-etf-1min-ohlcv/resolve/4b7e48c1e8265cc7d25baee55879dd5bbb24f74d/data/etf_1m/SH/{code}.parquet"
        p = cache / (code + ".parquet")
        if not p.exists():
            subprocess.run(
                ["curl", "-fsSL", "--retry", "2", url, "-o", str(p)], check=True
            )
        src[code] = {"url": url, "sha256": hashlib.sha256(p.read_bytes()).hexdigest()}
        df = pd.read_parquet(p)
        assert df.symbol.eq(code).all() and df.timestamp.is_unique
        df = df[
            (df.timestamp.dt.hour == 9)
            & df.timestamp.dt.minute.isin([30, 35])
            & (df.timestamp >= "20190422")
            & (df.timestamp < "20250701")
        ]
        for z in df.itertuples():
            extra.setdefault(code + "-" + z.timestamp.strftime("%Y%m%d"), {})[
                z.timestamp.strftime("%H%M")
            ] = [round(z.open, 3), int(z.volume)]
    files = json.loads((P / "sources.json").read_text())
    needs = {}
    for r in pd.read_csv(P / "orders.csv.gz", dtype=str).itertuples():
        if r.symbol != "IH" and r.day >= "20220906":
            needs.setdefault(r.contract, set()).add(r.next)
    for c, days in needs.items():
        p = fut / (c + ".csv")
        assert hashlib.sha256(p.read_bytes()).hexdigest() == files[c]["sha256"]
        with p.open() as f:
            for row in csv.reader(f):
                d = row[0][:10].replace("-", "")
                if d in days and row[0][11:16] == "10:25":
                    extra[c + "-" + d] = [float(row[4]), int(float(row[5]))]
    (P / "extra.json.gz").write_bytes(
        gzip.compress(json.dumps([src, extra], separators=(",", ":")).encode(), mtime=0)
    )


def expense(p, k):
    return (p * k / D(10000)).quantize(D(".01"), rounding=ROUND_HALF_UP) + D(".4") * k


def reconcile():
    original = read(A / "short-term-basis-carry-2026-12-27/market.json.gz")["sina"]
    spot = read(A / "short-term-basis-carry-2026-12-27/market.json.gz")["tencent"]
    div = {(r["code"], r["ex"].replace("-", "")): D(str(r["cash"])) for r in read(ACT)}
    ratios = {
        (code, r["date"].replace("-", "")): D(r["ratio"].split(":")[1])
        for code, v in read(FUNDS)["fhsp"].items()
        for r in v.get("splits", [])
    }
    by_day = {}
    with gzip.open(FUT, "rt") as f:
        for row in csv.DictReader(f):
            by_day.setdefault(row["day"], {})[row["code"]] = row
    cal = sorted(by_day)
    bars = read(P / "bars.json.gz")
    count = 0
    with gzip.open(P / "orders.csv.gz", "rt") as f:
        for r in csv.DictReader(f):
            day = r["day"]
            s = r["symbol"]
            i = cal.index(day)
            prev, n = cal[i - 1], cal[i + 1]
            assert n == r["next"]
            code = min(
                [c for c in by_day[prev] if c[:2] == s and c[2:] > day[2:6]],
                key=lambda c: (-int(by_day[prev][c]["volume"]), c),
            )
            assert r["contract"] == code
            idx, etf, k = SYMBOLS[s]
            old = D(str(spot[etf][prev][1]))
            # Recompute index quantity on original source (alternate vendor rounds index).
            ix = D(str(original[idx][prev][1]))
            assert abs(ix - D(str(spot[idx][prev][1]))) <= D(".00501")
            held = ix * k * ratios.get((etf, prev), 1) // (old * 100) * 100
            want = held * ratios.get((etf, day), 1)
            buy = (want / 100).to_integral_value(rounding=ROUND_CEILING) * 100
            price = D(str(spot[etf][n][0]))
            close = D(str(spot[etf][day][1]))
            first = held * (close * D("1.0005") - div.get((etf, n), 0))
            second = price * buy * D("1.0008") - (buy - want) * price
            entry = D(bars[code + "-" + day]["14:55"][0])
            settle = D(by_day[day][code]["settle"])
            exit_ = D(by_day[n][code]["open"])
            cash = (
                (settle - entry) * k
                - expense(entry, k)
                + (exit_ - settle) * k
                - expense(exit_, k)
            )
            assert held == D(r["shares"]) and buy == D(r["bought"])
            assert abs(first - second + cash - D(r["yuan"])) < D(".000001")
            assert abs((first - second) * 10000 / (held * close) - D(r["wait"])) < D(
                ".000001"
            )
            count += 1
    return count


def stress():
    _, x = read(P / "extra.json.gz")
    bars = read(P / "bars.json.gz")
    h = {
        (code, r[0][:10].replace("-", "")): r
        for code, rows in read(HOURS)["60"].items()
        for r in rows
        if r[0].endswith("10:30")
    }
    rows = []
    for r in pd.read_csv(P / "orders.csv.gz", dtype=str).itertuples():
        _, etf, k = SYMBOLS[r.symbol]
        base = float(r.value)

        def record(tag, ep, fp, initial, volume, r=r, base=base, k=k):
            assert ep > 0 and fp > 0 and volume > 0
            delta = (
                (float(r.op) - ep)
                * ((float(r.shares) * float(r.split)) + 0.0008 * int(r.bought))
                * 10000
                / base
            )
            other = (
                (
                    (fp - float(r.exit)) * k
                    + float(expense(D(r.exit), k) - expense(D(str(fp)), k))
                )
                * 10000
                / base
            )
            net = float(r.net)
            rows.append(
                {
                    "day": r.day,
                    "symbol": r.symbol,
                    "tag": tag,
                    "open": net,
                    "etf": net + delta,
                    "fut": net + other,
                    "both": net + delta + other,
                    "wait": float(r.wait) + delta,
                    "diff": abs(initial - float(r.op)) > 0.0001,
                    "share": int(r.bought) / volume,
                }
            )

        if etf != "512100":
            m = x[etf + "-" + r.next]
            bar = bars[r.contract + "-" + r.next]["09:35"]
            assert m["0935"][1] > 0 and float(bar[4]) > 0
            record("minute", m["0935"][0], float(bar[0]), *m["0930"])
        if r.symbol != "IH" and r.day >= "20220906":
            f, v = x[r.contract + "-" + r.next]
            e = h[etf, r.next]
            assert v > 0
            record("hour", e[4], f, e[1], e[5])
    df = pd.DataFrame(rows)
    (P / "timing.csv.gz").write_bytes(
        gzip.compress(df.to_csv(index=False, float_format="%.9f").encode(), mtime=0)
    )
    reports = {}
    for (s, t), g in df.groupby(["symbol", "tag"]):
        report = {
            "n": len(g),
            "diff": int(g["diff"].sum()),
            "over5": int((g.share > 0.05).sum()),
            "insufficient": int((g.share > 1).sum()),
        }
        for c in ("open", "etf", "fut", "both", "wait"):
            report[c] = [
                g[c].mean(),
                g[c].abs().mean(),
                -g[c].nsmallest(math.ceil(0.05 * len(g))).mean(),
            ]
        reports[s + "_" + t] = report
        print(
            s,
            t,
            len(g),
            report["diff"],
            report["over5"],
            report["insufficient"],
            [round(report[c][0], 2) for c in ("open", "etf", "fut", "both", "wait")],
        )
    return reports


if __name__ == "__main__":
    if len(sys.argv) > 1:
        snapshot(Path(sys.argv[1]), Path(sys.argv[2]))
    res = {"reconciled": reconcile(), "timing": stress()}
    (P / "audit.json").write_text(json.dumps(res, indent=2) + "\n")
