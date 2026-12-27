"""Replay independent flat cash flows and a 1% paired volume stress scenario."""

import gzip
import hashlib
import json
import math
import sys
from collections import defaultdict
from pathlib import Path
from zipfile import ZipFile

import pandas as pd
from source319 import COINS, ROOT


def slices(cache):
    orders = pd.read_csv(ROOT / "orders.csv.gz")
    normal = orders[orders["mode"] == "normal"]
    needed = defaultdict(set)
    for r in normal.itertuples():
        for d in [r.date, r.exit]:
            needed[r.coin, d[:7]].add(d)
    raw = {}
    for item in json.loads((ROOT / "sources.json").read_text()):
        c, m, k = [item[a] for a in ["coin", "month", "kind"]]
        if k not in ("spot", "perp") or (c, m) not in needed:
            continue
        p = cache / f"{c}-{m}-{k}.zip"
        assert hashlib.sha256(p.read_bytes()).hexdigest() == item["sha"]
        with ZipFile(p) as f:
            for line in f.read(f.namelist()[0]).decode("utf-8-sig").splitlines():
                fields = line.split(",")
                if not fields[0].isdigit():
                    continue
                ts = int(fields[0])
                if ts > 10**14:
                    ts //= 1000
                if not 17 * 3600000 <= ts % 86400000 < 19 * 3600000:
                    continue
                dt = pd.Timestamp(ts, unit="ms")
                if str(dt.date()) in needed[c, m]:
                    assert (c, k, ts) not in raw
                    raw[c, k, ts] = fields[5], fields[7]
    for key, item in json.loads((ROOT / "fixes.json").read_text()).items():
        c, k, _ = key.split("-", 2)
        for ms, a, b in item["rows"]:
            raw.setdefault((c, k, int(ms)), (a, b))
    records = [["coin", "day", "bar", "sVol", "sQuote", "pVol", "pQuote"]]
    for (c, _), days in sorted(needed.items()):
        for day in sorted(days):
            for i in range(24):
                ts = int(pd.Timestamp(day).value // 10**6 + 17 * 3600000 + i * 300000)
                records.append(
                    [
                        c,
                        day,
                        i,
                        *raw.get((c, "spot", ts), ["", ""]),
                        *raw.get((c, "perp", ts), ["", ""]),
                    ]
                )
    data = "".join(",".join(map(str, row)) + "\n" for row in records)
    (ROOT / "windows.csv.gz").write_bytes(gzip.compress(data.encode(), mtime=0))


def clip(units, step, svol, pvol):
    if not min(svol, pvol) > 0:
        return 0
    return min(units, math.floor(0.01 * min(svol, pvol) * step))


def fill(row):
    return row.sQuote / row.sVol, row.pQuote / row.pVol


def account(c, orders, quotes):
    bars = pd.read_csv(ROOT / "bars.csv.gz", names=["coin", "kind", "ms", "a", "b"])
    bars = bars[bars.coin == c]
    mark = {
        round(r.ms / 3600000): (r.a, r.b)
        for r in bars[bars.kind == "mark"].itertuples()
    }
    for d in json.loads((ROOT / "repairs.json").read_text()):
        if f"/{c}USDT/" in d["url"]:
            for t, o, h in d["hours"]:
                mark.setdefault(t // 3600000, (o, h))
    rates = {round(r.ms / 3600000): r.b for r in bars[bars.kind == "rate"].itertuples()}
    assert all(t % 8 == 0 for t in rates)
    out = []
    nav = 10000
    factor = 1000 if c == "BCH" else 1
    prev = 0
    for r in orders.itertuples():
        start = int(pd.Timestamp(r.date).value // 3600000000000) + 17
        finish = start + 240 + int(r.delayed)
        assert start > prev
        prev = finish
        a, b = fill(quotes[c, r.date, 0])
        x, y = fill(quotes[c, r.exit, 12 if r.delayed else 0])
        n = math.floor(nav * 0.35 / mark[start - 1][0] * factor)
        qty = n / factor
        assert (
            qty == r.quantity
            and sum(round(rates[start - j] * 1e8) for j in (1, 9, 17)) > 36000
        )
        paid = 0
        collateral = nav - qty * (a * 1.00115 + b * 0.00065)
        low = math.inf
        for t in range(start, finish + 1):
            paid += rates.get(t, 0) * mark[t][0]
            high = mark[t][1]
            low = min(low, (collateral / qty + b + paid) / high - 1)
        cost = (finish - start) / 24
        fee = qty * ((a + x) * 0.00115 + (b + y) * 0.00065)
        net = (x - a + b - y + paid) * qty - fee
        nav += net
        for value, original in [
            (net, r.pnl),
            (nav, r.nav),
            (fee, r.fees),
            (qty * paid, r.funding),
            (low, r.timed),
            ((nav - net) * (1.04 ** (cost / 365.25) - 1), r.cost4),
        ]:
            assert abs(value - original) < 1e-7, (c, r.date, value, original)
        entry = quotes[c, r.date, 0]
        taken = clip(n, factor, entry.sVol, entry.pVol)
        left = taken
        profit = 0
        charged = 0
        end = -1
        for i in range(24):
            if left == 0:
                break
            q = quotes[c, r.exit, i]
            size = clip(left, factor, q.sVol, q.pVol)
            if not size:
                continue
            s, p = fill(q)
            profit += (
                size
                / factor
                * (s * 0.99885 - a * 1.00115 + b * 0.99935 - p * 1.00065 + paid)
            )
            charged += size / n * r.initial * (1.04 ** ((10 + i / 288) / 365.25) - 1)
            left -= size
            end = i
        out.append(
            {
                "coin": c,
                "date": r.date,
                "full": r.pnl,
                "filled": taken / n,
                "residual": left / factor,
                "lastBar": end,
                "pnl": profit,
                "cost4": charged,
            }
        )
    return pd.DataFrame(out)


def verify_stats(c):
    daily = pd.read_csv(ROOT / "events.csv.gz")
    z = daily[
        (daily.coin == c) & (daily.hour == 17) & (~daily.missIn) & (~daily.missOut)
    ]
    tests = json.loads((ROOT / "results.json").read_text())[c]
    series = []
    for mask in [z.active, ~z.active]:
        g = z[mask]
        mean = math.fsum(g.net) / len(g)
        months = [0.0] * 81
        for row in g.itertuples():
            m = (int(row.day[:4]) - 2020) * 12 + int(row.day[5:7]) - 3
            months[m] += (row.net - mean) / len(g)
        series.append((mean, months))
    (v, a), (w, b) = series
    for name, mu, sc in [
        ("net", v, a),
        ("delta", v - w, [j - k for j, k in zip(a, b)]),
    ]:
        var = math.fsum(
            u * y * (1 - abs(i - j) / 7)
            for i, u in enumerate(sc)
            for j, y in enumerate(sc)
            if abs(i - j) < 7
        )
        assert abs(mu - tests[name]["mean"]) < 1e-10
        assert abs(mu / math.sqrt(var) - tests[name]["t"]) < 1e-8


def main():
    if len(sys.argv) > 1:
        slices(Path(sys.argv[1]))
    quotes = {
        (r.coin, r.day, r.bar): r
        for r in pd.read_csv(ROOT / "windows.csv.gz").fillna(0).itertuples()
    }
    src = pd.read_csv(ROOT / "orders.csv.gz")
    out = []
    for c in COINS:
        verify_stats(c)
        out.append(account(c, src[(src.coin == c) & (src["mode"] == "normal")], quotes))
    all_rows = pd.concat(out)
    all_rows.to_csv(ROOT / "replay.csv", index=False)
    for coin, df in all_rows.groupby("coin"):
        print(
            coin,
            "residual",
            df.residual.sum(),
            "partial",
            sum(df.filled < 1),
            "delayed",
            sum(df.lastBar > 0),
            "last",
            df.lastBar.max(),
        )
        for group in [df, df[df.date >= "2023"]]:
            print(
                len(group),
                group.full.sum(),
                group.pnl.sum(),
                (group.pnl - group.cost4).sum(),
            )


if __name__ == "__main__":
    main()
