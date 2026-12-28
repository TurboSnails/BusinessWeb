"""Convert calendar-hour marks and traded minutes to the L-300 panel."""

from datetime import timedelta

import numpy as np
import pandas as pd
from fetch340 import DAYS, HERE


def prices(x):
    g = x.index.floor("5min")
    mid = x[["open", "high", "low", "close"]].mean(axis=1)
    w = x.assign(px=mid * x.qty).groupby(g)
    z = pd.DataFrame(
        {
            "n": w.size(),
            "qty": w.qty.sum(),
            "proxy": w.px.sum() / w.qty.sum(),
            "hi": w.high.max(),
            "lo": w.low.min(),
        }
    )
    z["vwap"] = w.vol_quote.sum(min_count=5) / z.qty
    z["price"] = z.vwap.fillna(z.proxy)
    return z[(z.n == 5) & (z.qty > 0)]


def read(c):
    a = (
        pd.read_csv(
            HERE / "marks.csv.gz", parse_dates=["time"], float_precision="round_trip"
        )
        .set_index(["coin", "time"])
        .loc[c]
    )
    f = a.dropna(subset="rate")
    assert len(f) == 3 * len(DAYS)
    d = pd.DataFrame(index=DAYS)
    d["mark"] = a.open.iloc[16::24].values
    d["f"] = f.rate.groupby(f.index.normalize()).sum()
    actual = f.index + pd.to_timedelta(f.lag.to_numpy(), unit="s")
    cash = f.rate * a.open.loc[actual.floor("h")].to_numpy()
    d.loc[DAYS + timedelta(hours=17) <= actual[2::3], "f"] = np.nan
    d["cash"] = cash.groupby(f.index.normalize()).sum()
    d["negative"] = cash.clip(upper=0).groupby(f.index.normalize()).sum()
    d["other"] = d.cash
    x = (
        pd.read_csv(
            HERE / "minutes.csv.gz", parse_dates=["time"], float_precision="round_trip"
        )
        .set_index(["coin", "kind", "time"])
        .loc[c]
    )
    coverage = {}
    for k in ("spot", "perp"):
        z = prices(x.loc[k])
        for h, m in [(17, 0), (17, 5), (18, 0)]:
            key = str(h) if m == 0 else "late"
            y = z.reindex(DAYS + timedelta(hours=h, minutes=m))
            for col, suffix in [
                ("price", ""),
                ("qty", "Vol"),
                ("hi", "Hi"),
                ("lo", "Lo"),
                ("proxy", "Proxy"),
            ]:
                d[k + suffix + key] = y[col].values
            coverage[k + key] = {
                "missing": [str(t) for t in y.index[y.price.isna()]],
                "exact": int(y.vwap.count()),
                "proxy": int(y.price.count() - y.vwap.count()),
            }
    return d, a.high, coverage


if __name__ == "__main__":
    for c in ["BTC", "ETH"]:
        print(c, read(c)[2])
