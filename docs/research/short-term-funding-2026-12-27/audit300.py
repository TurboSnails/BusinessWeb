"""Independent raw ZIP reconstruction, no imports from trading engine."""

import hashlib
import json
from datetime import timedelta
from decimal import Decimal
from pathlib import Path

import numpy as np
import pandas as pd

HERE = Path(__file__).resolve().parent
RAW = Path("/tmp/bw300/months")
DAY = 86400000
FIRST = 1583020800000
COUNT = 2466


def source(c):
    files = json.loads((HERE / "sources.json").read_text())
    daily = json.loads((HERE / "repairs.json").read_text())
    for f in daily:
        f.update(coin=f["url"].split("USDT")[0][-3:], kind="mark")
    rate = np.full(COUNT * 3, np.nan)
    mark = np.full(COUNT * 24, np.nan)
    for k in ["rate", "mark", "spot", "perp"]:
        if k in ["spot", "perp"]:
            bars = np.full((COUNT * 288, 2), np.nan)
        for f in files + daily:
            if f["coin"] != c or f["kind"] != k:
                continue
            file = RAW / (
                f["url"].split("/")[-1]
                if "month" not in f
                else f"{c}-{f['month']}-{k}.zip"
            )
            assert hashlib.sha256(file.read_bytes()).hexdigest() == f["sha"]
            n = [0, 1, 2] if k in ("rate", "mark") else [0, 4, 5, 7]
            a = pd.read_csv(file, header=None, usecols=n, dtype=str)
            a = a[a[0].str.isdigit()]
            ms = a[0].astype("int64").to_numpy()
            if ms[0] > 10**14:
                ms //= 1000
            t = ms - FIRST
            if k == "rate":
                raw = [Decimal(v) * 100000000 for v in a[2]]
                assert all(int(v) == v for v in raw)
                rate[(t + 500) // 28800000] = list(map(int, raw))
            elif k == "mark":
                whole = t % 3600000 == 0
                assert np.isnan(mark[t[whole] // 3600000]).all()
                mark[t[whole] // 3600000] = a[1].astype(float).to_numpy()[whole]
            else:
                j = t // 300000
                assert (t % 300000 == 0).all() and len(j) == len(set(j))
                good = a[5].astype(float).values > 0
                bars[j[good], 0] = a.loc[good, 4].astype(float)
                bars[j[good], 1] = a.loc[good, 7].astype(float) / a.loc[good, 5].astype(
                    float
                )
        if k == "spot":
            spot = bars
    assert np.isfinite(rate).all() and np.isfinite(mark).all()
    return (
        rate.reshape(-1, 3).sum(axis=1),
        mark[16::24],
        mark[::8] * rate / 1e8,
        spot,
        bars,
    )


def price(s, p, i, j, funds, fee):
    a, b = s[i, 1], s[j, 1]
    u, v = p[i, 1], p[j, 1]
    return b - a + u - v + funds - fee * (0.00115 * (a + b) + 0.00065 * (u + v))


def equity(s, p, i, j, cash, qty, nav):
    # Include all synchronized 5m closes up to the start of the exit window.
    times = np.arange(i, j)
    a, b = s[times, 0], p[times, 0]
    fees = 0.00115 * s[i, 1] + 0.00065 * p[i, 1]
    good = np.isfinite(a + b)
    flows = np.where(times % 96 == 0, cash[times // 96], 0.0).cumsum()
    mark = nav + qty * (a - s[i, 1] + p[i, 1] - b + flows - fees)
    swing = max(float(np.nanmax(np.abs(np.diff(v)))) for v in (a, b)) * qty / nav
    return mark[good], int(sum(~good)), swing


def audit(key, data, trades, events, summary):
    rates, mark, funds, s, p = data
    h = int(key[3:])
    active = rates[:-h] * h > 360000
    dates = pd.date_range("2020-03-01", periods=len(active))
    logs = []
    holds = set()
    max_error = 0.0
    unit_error = 0.0
    for mode, hour, fee in [("normal", 17, 1), ("double", 17, 2), ("delay", 18, 1)]:
        cash = 10000.0
        lock = -1
        book = trades[(trades.rule == key) & (trades["mode"] == mode)]
        obs = events[(events.rule == key) & (events.hour == hour)]
        assert len(obs) == len(active) and list(obs.active) == list(active)
        count = 0
        if mode == "normal":
            path = [np.array([cash])]
            daily = []
        for n, day in enumerate(dates):
            i = n * 288 + hour * 12
            j = i + 288 * h
            r = obs.iloc[n]
            assert str(day.date()) == r.day
            if not np.isfinite(s[i, 1] + p[i, 1]):
                assert r.missIn
                continue
            delay = not np.isfinite(s[j, 1] + p[j, 1])
            assert r.missOut == delay
            if delay:
                j += 12
            funding = sum(funds[3 * (n + 1) : 3 * (n + h + 1)])
            unit = price(s, p, i, j, funding, fee)
            net = unit * 0.35 / mark[n]
            unit_error = max(
                unit_error, abs(net - (r.double if mode == "double" else r.net))
            )
            if mode == "normal" and not delay:
                daily.append((str(day.date())[:7], bool(active[n]), net))
            if not active[n] or n <= lock:
                continue
            qty = int(cash * 0.35 * 1000 / mark[n]) / 1000
            pnl = unit * qty
            entry = book.iloc[count]
            assert (
                entry.date == str(day.date())
                and entry.quantity == qty
                and str((day + timedelta(days=h)).date()) == entry.exit
            )
            max_error = max(
                max_error, abs(pnl - entry.pnl), abs(cash + pnl - entry.nav)
            )
            if mode == "normal":
                seq, missing, swing = equity(s, p, i, j, funds, qty, cash)
                path.extend([seq, np.array([cash + pnl])])
                u, v = p[i + 1, 1], p[j + 1, 1]
                late = pnl + qty * ((u - p[i, 1]) * 0.99935 - (v - p[j, 1]) * 1.00065)
                logs.append(
                    {
                        "rule": key,
                        "day": entry.date,
                        "exit": entry.exit,
                        "pnl": pnl,
                        "fees": entry.fees,
                        "basis": entry.basis,
                        "funding": qty * funding,
                        "latePerp": late,
                        "missBars": missing,
                        "maxSwing": swing,
                        "cost4": cash * (1.04 ** ((j - i) / 288 / 365.25) - 1),
                    }
                )
                holds.update(range(n, n + h))
            cash += pnl
            count += 1
            lock = n + h
        assert (
            len(book) == count
            and abs(summary["accounts"][mode]["profit"] - (cash - 10000)) < 1e-6
        )
    assert max_error < 1e-6 and unit_error < 1e-11
    path = np.concatenate(path)
    d = pd.DataFrame(daily, columns=["month", "flag", "net"])
    by = d.groupby(["month", "flag"]).net.mean().unstack().dropna()
    delta = by[True] - by[False]
    weights = d[d.flag].groupby("month").size().loc[delta.index]
    mean = d.groupby("flag").net.mean()
    assert (
        abs(mean[True] - summary["base"]["mean"]) < 1e-10
        and abs(mean[False] - summary["base"]["control"]) < 1e-10
    )
    l = pd.DataFrame(logs)

    def split(x):
        late = x.latePerp.dropna()
        return {
            "n": len(x),
            "pnl": x.pnl.sum(),
            "fees": x.fees.sum(),
            "plusCost": x.pnl.sum() - x.cost4.sum(),
            "lateCount": len(late),
            "latePnl": late.sum(),
            "baseSame": x.pnl.loc[late.index].sum(),
        }

    result = {
        "maxError": max_error,
        "maxReturnError": unit_error,
        "last": str(dates[active][-1].date()),
        "fiveMinDrawdown": (path / np.maximum.accumulate(path) - 1).min(),
        "missing": l.missBars.sum(),
        "swing": l.maxSwing.max(),
        "monthCount": len(delta),
        "eq": delta.mean(),
        "weighted": np.average(delta, weights=weights),
        "all": split(l),
        "since23": split(l[l.day >= "2023"]),
        "years": {k: split(v) for k, v in l.groupby(l.day.str[:4])},
    }
    return result, l, holds, set(np.where(active)[0])


def run():
    results = json.loads((HERE / "results.json").read_text())["tests"]
    orders = pd.read_csv(HERE / "orders.csv.gz")
    events = pd.read_csv(HERE / "events.csv.gz")
    out = {}
    logs = []
    held = {}
    triggers = {}
    for c in ("BTC", "ETH"):
        data = source(c)
        for k in [c + "5", c + "10"]:
            out[k], log, held[k], triggers[k] = audit(
                k, data, orders, events, results[k]
            )
            logs.append(log)
            print(k, out[k]["since23"])
    for name, x in [("dates", triggers), ("days", held)]:
        a = x["BTC10"]
        b = x["ETH10"]
        out[name] = {
            "BTC": len(a),
            "ETH": len(b),
            "both": len(a & b),
            "union": len(a | b),
        }
    (HERE / "audit.json").write_text(
        json.dumps(out, indent=2, allow_nan=False, default=lambda x: x.item()) + "\n"
    )
    pd.concat(logs).to_csv(HERE / "audit.csv", index=False)


if __name__ == "__main__":
    run()
