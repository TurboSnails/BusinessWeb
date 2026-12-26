"""Rebuild rank history, P2, trade legs and flow comparisons without main signal helpers."""

import gzip
import json
import sys
from collections import defaultdict, deque
from pathlib import Path
from statistics import fmean

import numpy as np
import pandas as pd

HERE = Path(__file__).resolve().parent
sys.path[:0] = [
    str(HERE.parents[2] / "research-py"),
    str(HERE.parent / "short-term-forced-2026-12-26"),
]
from factorlab import store
from factorlab.backtest import cost_model
from replay233 import p2


def rankings():
    with gzip.open(HERE / "stockconnect.json.gz", "rt") as f:
        raw = json.load(f)
    grouped = defaultdict(list)
    for b in raw:
        for r in b["rows"]:
            grouped[(r["TRADE_DATE"][:10], r["MUTUAL_TYPE"])].append(r)
    tape = {}
    history = defaultdict(lambda: deque(maxlen=20))
    for (d, side), g in sorted(grouped.items()):
        names = {r["SECURITY_CODE"] for r in g}
        if len(names) != 10 or sorted(r["RANK"] for r in g) != list(range(1, 11)):
            continue
        h = history[side]
        if len(h) == 20 and d >= "2015-01-01":
            for r in g:
                c = r["SECURITY_CODE"]
                assert (d, c) not in tape
                tape[d, c] = (
                    all(c not in batch for batch in h),
                    all(c in batch for batch in list(h)[-4:]),
                    r["RANK"] == 1,
                    r["NET_BUY_AMT"]
                    if (r["BUY_AMT"] or 0) + (r["SELL_AMT"] or 0) == r["DEAL_AMT"]
                    and (r["BUY_AMT"] or 0) - (r["SELL_AMT"] or 0) == r["NET_BUY_AMT"]
                    else None,
                )
        h.append(names)
    return tape


def read(k):
    return pd.read_csv(HERE / (k + ".csv.gz"), dtype={"code": str})


def main():
    tape = rankings()
    e = read("events")
    dates = pd.DatetimeIndex(read("curves").day.unique()).sort_values()
    stop = min(store.lockbox_start("cn"), pd.Timestamp("2023-11-01"))
    assert dates.max() < stop
    codes = sorted(set(e.code))
    raw = pd.read_parquet(
        store.market_dir("cn") / "prices.parquet",
        columns=[
            "date",
            "code",
            "volume",
            "amount",
            "is_suspended",
            "is_st",
            "ref_close",
            "open",
            "close",
            "open_adj",
            "close_adj",
        ],
        filters=[
            ("date", ">=", pd.Timestamp("2014-09-01")),
            ("date", "<", stop),
            ("code", "in", codes),
        ],
    )
    assert raw.date.max() < stop
    days = pd.DatetimeIndex(raw.date.unique()).sort_values()
    assert days[(days >= dates.min()) & (days <= dates.max())].equals(dates)
    market = {}
    for code, g in raw.groupby("code", observed=True):
        a = g.set_index("date").reindex(days)
        ratio = np.where(a.is_st.fillna(False), 0.05, 0.1)
        if code.startswith(("300", "301")):
            ratio[days >= "2020-08-24"] = 0.2
        if code.startswith(("688", "689")):
            ratio[:] = 0.2
        live = (
            (a.volume > 0) & ~a.is_suspended.fillna(True) & (a.open > 0) & (a.close > 0)
        )
        a["v"] = a.volume.where(live)
        a["up"] = live & (
            a.open.round(2) < np.floor(a.ref_close * (1 + ratio) * 100 + 0.500001) / 100
        )
        a["down"] = live & (
            a.open.round(2) > np.floor(a.ref_close * (1 - ratio) * 100 + 0.500001) / 100
        )
        med = a.amount.shift().rolling(20, min_periods=10).median()
        a["slip"] = np.select(
            [med >= 1e9, med >= 2e8, med >= 5e7], [0.0005, 0.001, 0.002], 0.004
        )
        market[code] = a
    fees = cost_model("cn")
    rb, rs = np.array([fees.rates(d) for d in days]).T
    data = {}
    for c, b in market.items():
        data[c] = (
            b.v.to_numpy(dtype=float),
            np.sign((b.close - b.open).to_numpy(dtype=float)),
            b.up.to_numpy(),
            b.down.to_numpy(),
            b.slip.to_numpy(),
            b.open_adj.to_numpy(dtype=float),
            b.close_adj.ffill().to_numpy(dtype=float),
        )
    n = 0
    max_abs = 0
    singles = defaultdict(list)
    checks = []
    for r in e.itertuples():
        i = days.get_loc(r.day)
        assert days[i + 1] == pd.Timestamp(r.buy)
        f, s, t, amount = tape[(r.day, r.code)]
        v, candle, buy, sell, slip, price, last = data[r.code]
        p = bool(p2(v[i - 10 : i + 1], candle[i - 9 : i + 1]))
        assert r.A and (f, s, t, p, f and p) == (r.F, r.S, r.T, r.V, r.G)
        if np.isfinite(v[i - 10 : i + 1]).all() and amount is not None:
            b = market[r.code]
            k = (
                r.code,
                r.day[:4],
                int(candle[i]),
                np.sign(b.close.iloc[i] - b.ref_close.iloc[i]),
            )
            if p:
                checks.append((k, amount > 0))
            else:
                singles[k].append(amount > 0)
        for offset, mult, ret in [(1, 1, r.net), (1, 2, r.stress), (2, 1, r.late_net)]:
            u = i + offset
            value = 0
            if buy[u]:
                cost = price[u] * (1 + rb[u] + mult * slip[u])
                cash = last[u + 30]
                for a in range(u + 10, u + 31):
                    if sell[a]:
                        cash = price[a] * (1 - rs[a] - mult * slip[a])
                        break
                value = cash / cost - 1
            assert np.isfinite(value) and abs(value - ret) < 1e-10
            max_abs = max(max_abs, float(abs(value - ret)))
            n += 1
    control = [(b, fmean(singles[k])) for k, b in checks if len(singles[k]) >= 5]
    observed = json.loads((HERE / "direction.json").read_text())["paired"]
    diff = fmean(b - c for b, c in control)
    assert len(control) == observed["n"] and abs(diff - observed["difference"]) < 1e-10
    out = {
        "ranked": len(tape),
        "checked": len(e),
        "legs": n,
        "max_error": max_abs,
        "paired": len(control),
        "difference": diff,
    }
    print(out)
    (HERE / "replay.json").write_text(json.dumps(out, indent=2) + "\n")


if __name__ == "__main__":
    main()
