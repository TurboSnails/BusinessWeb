"""Alternative checks using dated raw bars, historical ex records and the former lot study."""

import calendar
import json
import sys
from pathlib import Path

import numpy as np
import pandas as pd
from scipy.stats import hypergeom

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parents[2] / "research-py"))
from factorlab import store


def cutoff(d):
    m = d.month % 12 + 1
    y = d.year + int(m == 1)
    return pd.Timestamp(y, m, min(d.day, calendar.monthrange(y, m)[1]))


def compare(p, s):
    old = HERE.parent / "short-term-dividend-clock-2026-12-29/lots.csv.gz"
    a = pd.read_csv(old, dtype={"code": str}, parse_dates=["buy", "date"])
    z = p[["buy", "code", "filled"]].merge(a[a.high], on=["buy", "code"])
    z = z[z.filled].set_index(["buy", "code", "date"]).sort_index()
    check = {}
    for k in ["20", "M"]:
        x = s[s.cycle == k]
        f = (
            x[(x.buy.dt.day <= 28) & (x.buy.map(cutoff) == x.date)]
            .set_index(["buy", "code", "date"])
            .sort_index()
        )
        q = (
            z
            if k == "M"
            else z.reset_index()
            .merge(p[["buy", "code", "sell20"]], on=["buy", "code"])
            .query("sell20==date")
            .set_index(["buy", "code", "date"])
            .sort_index()
        )
        pd.testing.assert_index_equal(f.index, q.index)
        assert np.allclose(q.net, f.net, atol=1e-9, rtol=0)
        check[k] = {"common": len(q), "added": len(x) - len(q)}
    return check


def run():
    p = pd.read_csv(
        HERE / "pool.csv.gz",
        dtype={"code": str},
        parse_dates=["buy", "sell20", "sellM"],
    )
    s = pd.read_csv(
        HERE / "signals.csv.gz",
        dtype={"code": str, "cycle": str},
        parse_dates=["buy", "date", "ex", "late"],
    )
    ex = pd.read_csv(
        HERE.parent / "short-term-ex-cash-2026-12-27/priced.csv.gz",
        usecols=["code", "ex", "high", "cash10", "prev"],
        parse_dates=["ex"],
        dtype={"code": str},
    )
    hi = ex[ex.high].sort_values("ex")
    lag = pd.merge_asof(
        p[["buy", "code"]],
        hi,
        by="code",
        left_on="buy",
        right_on="ex",
        allow_exact_matches=False,
    )
    assert ((lag.buy - lag.ex).dt.days.between(1, 365) == p.D).all()
    dates = s.merge(hi, on=["ex", "code"], validate="many_to_one")
    assert len(dates) == len(s) and np.allclose(dates.cash * 10, dates.cash10)
    assert ((s.ex > s.buy) & (s.ex < s.date)).all()
    stop = pd.Timestamp("2023-04-01")
    assert stop <= store.lockbox_start("cn")
    bars = pd.read_parquet(
        store.market_dir("cn") / "prices.parquet",
        columns=[
            "code",
            "date",
            "open",
            "close",
            "amount",
            "ref_close",
            "is_st",
            "is_suspended",
            "volume",
        ],
        filters=[("date", ">=", pd.Timestamp("2016-10-01")), ("date", "<", stop)],
    )
    cal = pd.DatetimeIndex(bars.date.unique()).sort_values()
    a = p.drop_duplicates("buy")
    t = cal.get_indexer(a.buy)
    month = cal.searchsorted(a.buy.map(cutoff))
    for k, j in [("20", t + 20), ("M", month)]:
        assert (cal[j] == a["sell" + k]).all()
        assert np.array_equal(
            a["edge" + k], cal.searchsorted(a.buy.map(cutoff), side="right") == j + 1
        )
    assert (a.buy.dt.month.mod(2).eq(1) == (a.phase <= 10)).all()
    assert np.array_equal(
        a.phase.sub(1) % 10, t - cal.searchsorted(a.buy.dt.to_period("M").dt.start_time)
    )
    c = pd.Index(p.code.unique())
    bars = bars[bars.code.isin(c)]
    i, j = cal.get_indexer(bars.date), c.get_indexer(bars.code)

    def wide(v):
        mat = np.full((len(cal), len(c)), np.nan)
        mat[i, j] = v
        return mat

    op, cl = wide(bars.open), wide(bars.close)
    scale = np.where(
        bars.code.str.startswith(("688", "689"))
        | (bars.code.str.startswith(("300", "301")) & (bars.date >= "2020-08-24")),
        20,
        np.where(bars.is_st.fillna(False), 5, 10),
    )
    live = (
        (bars.volume > 0)
        & ~bars.is_suspended.fillna(True)
        & (bars.open > 0)
        & (bars.close > 0)
    )
    buy = wide(
        live
        & (bars.open * 100 < np.floor(bars.ref_close * (100 + scale) + 0.500001) - 0.49)
    )
    sell = wide(
        live
        & (bars.open * 100 > np.floor(bars.ref_close * (100 - scale) + 0.500001) + 0.49)
    )
    b, jj = cal.get_indexer(p.buy), c.get_indexer(p.code)
    limit = np.floor(cl[b - 1, jj] * 105 + 1e-7)
    assert np.allclose(limit, p.limit * 100) and (limit * 10.1 <= 20000).all()
    assert np.array_equal(
        (buy[b, jj] == 1) & (op[b, jj] * 100 <= limit + 0.00001), p.filled
    )
    adv = (
        pd.DataFrame(wide(bars.amount)).rolling(20, min_periods=10).median().to_numpy()
    )
    dt = cal.get_indexer(s.date)
    col = c.get_indexer(s.code)

    def balance(extra):
        tradable = sell[dt[:, None] + np.arange(extra, 11), col[:, None]] == 1
        assert tradable.any(axis=1).all()
        ix = dt + extra + tradable.argmax(axis=1)
        amt = adv[ix - 1, col]
        slip = np.select(
            [amt >= 1e9, amt >= 2e8, amt >= 5e7], [0.0005, 0.001, 0.002], 0.004
        )
        v = 1000 * op[ix, col]
        return ix, v * (1 - 0.00101 - slip) - np.maximum(
            v / 4000, 5
        ) - s.cash * np.where(ix == dt, 200, 100)

    early, x = balance(0)
    late, y = balance(1)
    assert np.array_equal(cal[late], s.late)
    diff = y - x * (1 + 0.02 * (cal[late] - cal[early]).days / 365)
    err = float(abs(diff - s.netYuan).max())
    assert err < 1e-7 and not s.bad.any()
    out = {"common": compare(p, s), "maxErrorYuan": err, "pool": len(p)}
    phases = pd.read_csv(HERE / "phases.csv.gz")
    results = json.loads((HERE / "results.json").read_text())["tests"]
    for rule, r in results.items():
        k = rule[1:]
        src = p[p.D] if rule[0] == "D" else p
        h = s[s.D] if rule[0] == "D" else s
        hit = (
            h[h.cycle == k].groupby("buy").agg(n=("code", "size"), v=("netYuan", "sum"))
        )
        z = (
            src.groupby(["year", "phase", "buy"])
            .size()
            .rename("total")
            .reset_index()
            .join(hit, on="buy")
            .fillna(0)
        )
        assert z.total.min() >= 10
        z["q"] = hypergeom.pmf(0, z.total, z.n, 10)
        z["amount"] = 10 * z.v / z.total
        g = z.groupby(["year", "phase"])
        ref = phases[phases.rule == rule].sort_values(["year", "phase"])
        assert np.allclose(g.amount.sum(), ref.net)
        assert np.allclose(1 - g.q.prod(), ref.chance)
        assert (
            abs(ref.chance.mean() - r["chance"]) < 1e-9
            and abs(ref.net.mean() - r["net"]) < 1e-8
        )
        out[rule] = {
            "n": len(ref),
            "signalYears": int((ref.chance > 0).sum()),
            "lossYears": int((ref.net < 0).sum()),
            "simulationChanceError": abs(r["chance"] - r["simChance"]),
            "simulationNetError": abs(r["net"] - r["simNet"]),
        }
    (HERE / "audit.json").write_text(json.dumps(out, indent=2) + "\n")
    print(out)


if __name__ == "__main__":
    run()
