"""Rebuild both sell calendars, dividend amounts and terminal balances from raw bars."""

import json
import sys
from pathlib import Path

import numpy as np
import pandas as pd

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parents[2] / "research-py"))
from factorlab import store


def run():
    a = pd.read_csv(
        HERE / "lots.csv.gz",
        dtype={"code": str},
        parse_dates=["date", "buy", "early", "late", "ex"],
    )
    source = pd.read_csv(
        HERE.parent / "short-term-ex-cash-2026-12-27/events.csv.gz",
        dtype={"code": str},
        parse_dates=["ex", "record"],
    )
    e = (
        source.drop_duplicates(["code", "ex"], keep=False)
        .set_index(["code", "ex"])
        .loc[pd.MultiIndex.from_frame(a[["code", "ex"]])]
        .reset_index()
    )
    assert (a.buy.dt.day <= 28).all() and (
        a.buy + pd.DateOffset(months=1) == a.date
    ).all()
    assert ((a.buy <= e.record) & (a.ex < a.date)).all()
    assert np.allclose(e.cash10 / 10, a.cash)
    assert pd.Timestamp("2023-08-16") <= store.lockbox_start("cn")
    raw = pd.read_parquet(
        store.market_dir("cn") / "prices.parquet",
        columns=[
            "date",
            "code",
            "close",
            "open",
            "ref_close",
            "is_suspended",
            "volume",
            "is_st",
            "amount",
        ],
        filters=[
            ("date", ">=", pd.Timestamp("2015-09-01")),
            ("date", "<", pd.Timestamp("2023-08-16")),
        ],
    )
    cal = pd.DatetimeIndex(raw.date.unique()).sort_values()
    names = pd.Index(a.code.unique())
    raw = raw[raw.code.isin(names)]
    rows = cal.get_indexer(raw.date)
    cols = names.get_indexer(raw.code)

    def matrix(series):
        out = np.full((len(cal), len(names)), np.nan)
        out[rows, cols] = series
        return out

    op = matrix(raw.open)
    cl = matrix(raw.close)
    i, j = cal.get_indexer(a.date), names.get_indexer(a.code)
    assert np.allclose(cl[i - 1, j], a.close)
    assert np.allclose(cl[cal.get_indexer(e.record), j], a.recordClose)
    assert np.array_equal(a.high, e.cash10 + 1e-10 >= a.recordClose * 0.3)
    wide = raw.code.str.startswith(("688", "689")) | (
        raw.code.str.startswith(("300", "301")) & (raw.date >= "2020-08-24")
    )
    limit = np.where(wide, 80, np.where(raw.is_st.fillna(False), 95, 90))
    floor = np.floor(raw.ref_close * limit + 0.500001)
    sale = matrix(
        (raw.open * 100 > floor + 0.49)
        & ~raw.is_suspended.fillna(True)
        & (raw.volume > 0)
        & (raw.close > 0)
    )
    windows = sale[i[:, None] + np.arange(11), j[:, None]] == 1
    adv = (
        pd.DataFrame(matrix(raw.amount)).rolling(20, min_periods=10).median().to_numpy()
    )

    def settle(skip, expected):
        available = windows[:, skip:]
        traded = available.any(axis=1)
        ix = np.where(traded, i + skip + available.argmax(axis=1), i + 10)
        assert np.array_equal(expected.notna(), traded)
        assert (cal[ix[traded]] == expected[traded]).all()
        v = 1000 * op[ix, j]
        amt = adv[ix - 1, j]
        slip = np.select(
            [amt >= 1e9, amt >= 2e8, amt >= 5e7], [0.0005, 0.001, 0.002], 0.004
        )
        fee = np.maximum(v / 4000, 5) + v * 0.00101 + v * slip
        tax = e.cash10.to_numpy() * np.where(ix == i, 20, 10)
        return ix, np.where(traded, v - fee - tax, 0)

    b, x = settle(0, a.early)
    h, y = settle(1, a.late)
    assert np.array_equal(b == h, a.blocked)
    dates = (cal[h] - cal[b]).days.to_numpy()
    assert np.array_equal(a.elapsed, dates)
    assert (a.loc[~a.bad & ~a.blocked, "q"] == op[h, j][~a.bad & ~a.blocked]).all()
    est = (np.where(a.bad, 0, y) - x * (1 + dates / 18250)) * 10 / a.close
    err = abs(est - a.net).max()
    assert err < 1e-8
    tests = json.loads((HERE / "results.json").read_text())["tests"]
    out = {
        "pairs": len(a),
        "maxErrorBp": err,
        "bothNoSale": int(a.early.isna().sum()),
        "lateNoSale": int((a.early.notna() & a.late.isna()).sum()),
    }
    for k, s in [("A", a), ("H", a[a.high])]:
        est2 = est.loc[s.index].groupby(s.date).mean()
        assert abs(est2.mean() - tests[k]["net"]) < 1e-8
        out[k] = {
            "mean": est2.mean(),
            "zeroExceptional": s.net.mask(s.bad, 0).groupby(s.date).mean().mean(),
            "equalLot": s.net.mean(),
            "worstDay": est2.min(),
            "yearsPositive": int((est2.groupby(est2.index.year).mean() > 0).sum()),
            "down2pct": float((s.net < -200).mean()),
            "differentDates": int((~s.blocked).sum()),
            "extraDelay": int(((h[s.index] > i[s.index] + 1) & ~s.blocked).sum()),
        }
    (HERE / "audit.json").write_text(json.dumps(out, indent=2) + "\n")
    print(out)


if __name__ == "__main__":
    run()
