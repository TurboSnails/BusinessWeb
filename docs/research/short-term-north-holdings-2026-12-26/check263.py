"""Check saved rows from daily prices, holdings and controls using rolling sums."""

import json

import numpy as np
import pandas as pd
from hold263 import HERE, base, read


def validate():
    d, sel = read()
    data = pd.read_parquet(
        base.store.market_dir("cn") / "prices.parquet",
        columns=[
            "date",
            "code",
            "open",
            "close",
            "ref_close",
            "volume",
            "is_suspended",
        ],
        filters=[
            ("date", ">=", pd.Timestamp("2017-06-01")),
            ("date", "<=", pd.Timestamp("2023-08-25")),
            ("date", "<", base.CUT),
            ("code", "in", sel.code.tolist()),
        ],
    )
    days = pd.DatetimeIndex(data.date.unique()).sort_values()

    def matrix(field):
        return data.pivot(index="date", columns="code", values=field).reindex(days)

    v = matrix("volume")
    c = matrix("close")
    op = matrix("open")
    ref = matrix("ref_close")
    live = (v > 0) & (op > 0) & (c > 0) & matrix("is_suspended").eq(False)
    up = c > op
    down = c < op

    def ten(a):
        return a.rolling(10).sum()

    a, b = ten(up), ten(down)
    eligible = (
        (a >= 3)
        & (b >= 3)
        & live.rolling(11).sum().eq(11)
        & ten((ref - c.shift()).abs() < 0.005).eq(10)
    )
    p2 = (
        (ten(up & (v.diff() > 0)) >= np.ceil(a * 2 / 3))
        & (ten(down & (v.diff() < 0)) >= np.ceil(b * 2 / 3))
        & (10 * ten(v.where(up, 0)) * b >= 13 * ten(v.where(down, 0)) * a)
    )
    h = d.pivot(index="day", columns="code", values="hold").reindex(
        index=days, columns=v.columns
    )
    z = pd.read_csv(
        HERE / "eligible.csv.gz",
        dtype={"code": str},
        parse_dates=["day"],
        float_precision="round_trip",
    )
    i, j = days.get_indexer(z.day), v.columns.get_indexer(z.code)
    assert i.min() >= 10 and j.min() >= 0
    assert eligible.to_numpy()[i, j].all()
    np.testing.assert_array_equal(z.hit, p2.to_numpy()[i, j])
    np.testing.assert_array_equal(z.past, (h - h.shift(10)).to_numpy()[i, j])
    np.testing.assert_array_equal(z.vol10, ten(v).to_numpy()[i, j])
    later = (h.shift(-5) - h).where(
        (live & ((ref - c.shift()).abs() < 0.005)).rolling(5).sum().shift(-5).eq(5)
    )
    np.testing.assert_array_equal(z.future, later.to_numpy()[i, j])
    np.testing.assert_array_equal(
        z.joint, ((z.past > 0) & (z.future > 0)).astype(float).where(z.future.notna())
    )
    p = pd.read_csv(
        HERE / "pairs.csv.gz",
        dtype={"code": str},
        parse_dates=["day"],
        float_precision="round_trip",
    )
    pool = {}
    fields = ["code", "year", "candle", "change"]
    for k, g in z[~z.hit].groupby(fields):
        pool[k] = list(zip(g.index, g.ret, g.trend, g.t, strict=True))
    windows = {}
    for r in z[z.hit].itertuples():
        key = tuple(getattr(r, name) for name in fields)
        close = [
            ((100 * (x - r.ret)) ** 2 + (100 * (y - r.trend) / 3) ** 2, t, idx)
            for idx, x, y, t in pool.get(key, [])
            if abs(x - r.ret) <= 0.01 + 1e-14 and abs(y - r.trend) <= 0.03 + 3e-14
        ]
        if len(close) >= 5:
            windows[r.Index] = [e[2] for e in sorted(close)[:5]]
    assert len(windows) == len(p) == p.row_id.nunique()
    idx = np.array([windows[row] for row in p.row_id])
    np.testing.assert_array_equal(idx, p[["c1", "c2", "c3", "c4", "c5"]])
    stats = json.loads((HERE / "results.json").read_text())
    for col in ["up", "net", "later", "share", "share5", "joint", "gross"]:
        diff = z[col].to_numpy()[p.row_id] - z[col].to_numpy()[idx].mean(axis=1)
        np.testing.assert_allclose(diff, p["diff_" + col], atol=1e-13)
        np.testing.assert_allclose(np.nanmean(diff), stats["all"][col][2], atol=1e-13)
    print(
        len(z),
        "eligible rows,",
        len(p),
        "matches,",
        p.diff_later.count(),
        "future rows verified",
    )


if __name__ == "__main__":
    validate()
