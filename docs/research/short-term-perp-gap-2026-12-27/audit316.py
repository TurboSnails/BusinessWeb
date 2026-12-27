"""Independent pandas joins and daily lags for L-316 base results."""

import json
from datetime import timedelta
from pathlib import Path

import numpy as np
import pandas as pd

P = Path(__file__).resolve().parent
B = P.parent / "short-term-funding-2026-12-27"
Y = P.parent / "short-term-bybit-2026-12-27"
DAYS = pd.date_range("2021-08-01", "2026-11-30")


def table(c, b, y):
    b = b[b.coin == c].copy()
    y = y[y.coin == c].copy()
    missing = np.array(
        [
            h
            for r in json.loads((B / "repairs.json").read_text())
            if c + "USDT" in r["url"]
            for h in r["hours"]
        ]
    )
    extra = pd.Series(
        missing[:, 1], index=pd.to_datetime(missing[:, 0].astype("int64"), unit="ms")
    )
    data = pd.DataFrame(index=DAYS)
    for market, marks, prices, rates in [
        (
            "B",
            pd.concat([b.loc[b.kind == "mark", "a"], extra]),
            b[b.kind == "perp"],
            b.loc[b.kind == "rate", "b"],
        ),
        (
            "Y",
            y.loc[y.kind == "mark", "a"],
            y[y.kind == "linear"],
            y.loc[y.kind == "fund", "a"],
        ),
    ]:
        rates = rates.copy()
        rates.index = rates.index.round("min")
        hourly = pd.date_range(DAYS[0], periods=3 * len(DAYS), freq="8h")
        part = pd.DataFrame({"r": rates.reindex(hourly), "m": marks.reindex(hourly)})
        assert not part.isna().any().any()
        prices = prices.loc[prices.index.strftime("%H:%M") == "17:00"].copy()
        prices.index = prices.index.normalize()
        data[market + "r"] = part.r.resample("D").sum()
        data[market + "m"] = part.m.resample("D").last()
        data[market + "f"] = (part.r * part.m).resample("D").sum()
        data[market + "p"] = (
            prices.b / prices.a.where(prices.a > 0)
            if market == "B"
            else prices.f / prices.e.where(prices.e > 0)
        )
    high = data[["Bm", "Ym"]].max(axis=1)
    gap = (data.Br - data.Yr).round(8)
    side = np.sign(gap)
    data["gap"] = gap * 10000
    data["trigger"] = gap.abs() > 0.00027
    cash = data.Bf - data.Yf
    paths = pd.DataFrame({i: cash.shift(-i) * side for i in range(1, 11)})
    data["fund"] = paths.sum(axis=1, min_count=10)
    basis = data.Bp - data.Yp
    data["price"] = side * (basis - basis.shift(-10))
    amount = data.Bp + data.Yp
    data["turnover"] = amount + amount.shift(-10)
    cost = data.Bp * 0.00065 + data.Yp * 0.00070
    data["cost"] = cost + cost.shift(-10)
    data["net"] = data.fund + data.price - data.cost
    data["scale"] = 3000 / high
    return data, paths


def audit(c, full, paths, events, orders):
    z = full[full.gap.ne(0)].dropna()
    a = events[(events.coin == c) & (events["mode"] == "base")].set_index("day")
    assert z.index.equals(a.index) and (a.active == z.trigger).all()
    np.testing.assert_allclose(z.gap, a.spread, atol=1e-9)
    err = {}
    for key in ["fund", "price", "cost", "net"]:
        err[key] = float((z[key] * z.scale - a[key]).abs().max())
        assert err[key] < 1e-7
    g = z[z.trigger]
    q = orders[(orders.coin == c) & (orders["mode"] == "base")].set_index("day")
    eligible = DAYS[0]
    days = []
    for d in g.index:
        if d >= eligible:
            days.append(d)
            eligible = d + timedelta(days=11)
    assert q.index.equals(pd.DatetimeIndex(days))
    for market, name in [("B", "bin"), ("Y", "by")]:
        np.testing.assert_allclose(q[name + "_open"], full[market + "p"].loc[q.index])
        np.testing.assert_allclose(
            q[name + "_close"], full[market + "p"].loc[q.index + timedelta(days=10)]
        )
        side = np.sign(q.spread) * (-1 if market == "B" else 1)
        netfees = sum(
            full[market + "f"].reindex(q.index + timedelta(days=i)).to_numpy()
            for i in range(1, 11)
        )
        op = q[name + "_open"]
        cl = q[name + "_close"]
        result = side * (cl - op - netfees) - (op + cl) * (
            0.00065 if market == "B" else 0.0007
        )
        cash = 5000 + (result * q.qty).cumsum()
        np.testing.assert_allclose(cash, q[name + "_cash"], atol=1e-7, rtol=0)
    qty_steps = 1000 if c == "BTC" else 100
    target = (
        np.floor(
            q[["bin_cash", "by_cash"]].min(axis=1).shift(1, fill_value=5000)
            * 0.6
            * g.scale.loc[q.index]
            / 3000
            * qty_steps
        )
        / qty_steps
    )
    np.testing.assert_allclose(target, q.qty)
    delayed = {}
    for mode in ["bin_late", "by_late"]:
        x = events[
            (events.coin == c) & (events["mode"] == mode) & events.active
        ].set_index("day")
        delta = x.net.reindex(g.index) - a.loc[g.index, "net"]
        assert not delta.isna().any()
        delayed[mode] = [float(delta.min()), float(delta.max())]
    return {
        "rows": len(z),
        "errors": err,
        "orders": len(q),
        "days": paths.loc[g.index].mul(g.scale, axis=0).mean().tolist(),
        "fraction": (g.fund * g.scale).mean() / a.loc[g.index, "forecast"].mean(),
        "break_even": (g.scale * (g.fund + g.price)).sum()
        / (g.scale * g.turnover).sum()
        * 10000,
        "lag_effect": delayed,
        "low_balances": q[["bin_cash", "by_cash"]].min().tolist(),
    }


def main():
    b = pd.read_csv(B / "bars.csv.gz", names=["coin", "kind", "ms", "a", "b"])
    y = pd.read_csv(
        Y / "tape.csv.gz", names=["coin", "kind", "ms", "a", "b", "c", "d", "e", "f"]
    )
    for x in (b, y):
        x.index = pd.to_datetime(x.ms, unit="ms")
    events = pd.read_csv(P / "events.csv.gz", parse_dates=["day"])
    orders = pd.read_csv(P / "orders.csv.gz", parse_dates=["day"])
    result = {c: audit(c, *table(c, b, y), events, orders) for c in ("BTC", "ETH")}
    (P / "audit.json").write_text(json.dumps(result, indent=2, allow_nan=False) + "\n")


if __name__ == "__main__":
    main()
