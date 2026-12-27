"""After-result dependence on overlapping carry trades and synchronous five-minute drawdowns."""

import hashlib
import json
import sys
from datetime import timedelta
from pathlib import Path

import numpy as np
import pandas as pd
from risk319 import inputs
from source319 import COINS, PRIOR, ROOT


def dates(r):
    return set(pd.date_range(r.date, periods=10))


def load_closes(coin, trades, cache):
    wanted = pd.DatetimeIndex(
        np.concatenate(
            [
                pd.date_range(
                    pd.Timestamp(r.date) + timedelta(hours=17),
                    periods=2880,
                    freq="5min",
                ).to_numpy()
                for r in trades.itertuples()
            ]
        )
    )
    assert wanted.is_unique
    months = set(wanted.strftime("%Y-%m"))
    series = {}
    for k in ("spot", "perp"):
        frames = []
        for src in json.loads((ROOT / "sources.json").read_text()):
            if src["kind"] != k or src["coin"] != coin or src["month"] not in months:
                continue
            p = cache / f"{coin}-{src['month']}-{k}.zip"
            assert hashlib.sha256(p.read_bytes()).hexdigest() == src["sha"]
            z = pd.read_csv(p, header=None, usecols=[0, 4, 5], dtype=str)
            z = z[z[0].str.isdigit()]
            raw = z[0].astype("int64")
            ts = pd.to_datetime(raw.where(raw < 10**14, raw // 1000), unit="ms")
            values = z[4].astype(float).where(z[5].astype(float) > 0)
            frames.append(pd.Series(values.to_numpy(), index=ts))
        series[k] = pd.concat(frames).reindex(wanted)
    return pd.DataFrame(series)


def main(cache=None):
    main_orders = pd.read_csv(PRIOR / "orders.csv.gz")
    other = main_orders[
        (main_orders["mode"] == "normal") & main_orders.rule.isin(["BTC10", "ETH10"])
    ]
    big = set().union(*(dates(r) for r in other.itertuples()))
    book = pd.read_csv(ROOT / "orders.csv.gz")
    q = pd.read_csv(ROOT / "replay.csv")
    report = {}
    for c in COINS:
        a = book[(book.coin == c) & (book["mode"] == "normal")]
        assert not a.delayed.any()
        file = ROOT / f"{c}-close.csv.gz"
        if cache:
            z = load_closes(c, a, cache)
            z.to_csv(file, compression={"method": "gzip", "mtime": 0})
        z = pd.read_csv(file, index_col=0, parse_dates=True)
        d, high, cash, _ = inputs(c)
        missing = 0
        mae = []
        navs = [pd.Series([10000.0], index=[d.index[0]])]
        days = set()
        for r in a.itertuples():
            date = pd.Timestamp(r.date)
            days.update(dates(r))
            window = pd.date_range(
                date + timedelta(hours=17), periods=2880, freq="5min"
            )
            bars = z.loc[window]
            missing += int(bars.isna().any(axis=1).sum())
            spot, perp = d.loc[date, ["spot17", "perp17"]]
            earned = cash.reindex(window, fill_value=0).cumsum()
            assert abs(earned.iloc[-1] * r.quantity - r.funding) < 1e-7
            nav = r.initial + r.quantity * (
                bars.spot
                - spot
                + perp
                - bars.perp
                + earned
                - spot * 0.00115
                - perp * 0.00065
            )
            mae.append(min(nav.min(), r.nav) / r.initial - 1)
            nav.index += timedelta(minutes=5)
            navs.extend(
                [
                    nav.dropna(),
                    pd.Series([r.nav], index=[window[-1] + timedelta(minutes=10)]),
                ]
            )
        curve = pd.concat(navs)
        assert curve.index.is_monotonic_increasing and curve.index.is_unique
        dd = curve / curve.cummax() - 1
        low = a.loc[a.timed.idxmin()]
        t = pd.Timestamp(low.lowHour)
        recent = q[(q.coin == c) & (q.date >= "2023")]
        pnl = recent.pnl - recent.cost4
        report[c] = {
            "overlap": len(days & big),
            "held": len(days),
            "missing": missing,
            "expected": len(z),
            "dd": dd.min(),
            "minFromEntry": min(mae),
            "peakValue": curve.loc[: dd.idxmin()].max(),
            "troughValue": curve.loc[dd.idxmin()],
            "trough": str(dd.idxmin()),
            "peak": str(curve.loc[: dd.idxmin()].idxmax()),
            "lowDate": low.date,
            "hour": str(t),
            "markHigh": high.loc[t],
            "received": cash.loc[pd.Timestamp(low.date) + timedelta(hours=17) : t].sum()
            * low.quantity,
            "recent": pnl.sum(),
            "best": pnl.max(),
            "bestDate": recent.loc[pnl.idxmax(), "date"],
            "drop": pnl.sum() - pnl.max(),
        }
    print(report)
    (ROOT / "audit.json").write_text(
        json.dumps(report, allow_nan=False, indent=2) + "\n"
    )


if __name__ == "__main__":
    main(Path(sys.argv[1]) if len(sys.argv) > 1 else None)
