"""Audit chronology, recompute daily statistics and check actual price gaps."""

import json
import sys

import numpy as np
import pandas as pd

from titles303 import HERE, classify

sys.path.insert(0, str(HERE.parent / "short-term-preview-2026-12-27"))
# isort: split
from audit295 import independent_returns

REFS = ["style", "industry", "tape"]


def timeline(e):
    from resume303 import base, lib

    prices = pd.read_parquet(
        base.store.market_dir("cn") / "prices.parquet",
        columns=[
            "code",
            "date",
            "volume",
            "open",
            "close",
            "close_adj",
            "is_suspended",
        ],
        filters=[("date", ">=", pd.Timestamp("2008-01-01")), ("date", "<", lib.CUT)],
        use_threads=False,
    )
    days = pd.DatetimeIndex(sorted(prices.date.unique()))
    traded = prices[
        (prices.volume > 0)
        & (prices.open > 0)
        & (prices.close > 0)
        & prices.is_suspended.eq(False)
        & prices.code.isin(e.code)
    ]
    live = {k: q.sort_values("date") for k, q in traded.groupby("code")}
    for r in e.itertuples():
        q = live[r.code]
        i = q.date.searchsorted(r.date)
        assert (
            q.date.iloc[i] == r.resume
            and q.date.iloc[i - 1] == r.pre
            and q.date.iloc[i + 1] == r.day
        )
        assert (
            r.p == days.get_loc(r.pre)
            and r.r == days.get_loc(r.resume)
            and r.t == days.get_loc(r.day) == r.r + 1
        )
        assert (
            0 <= r.r - days.searchsorted(r.date) <= 2
            and days[r.t + 1] == r.buy
            and 1 <= r.halt == r.r - r.p - 1 <= 10
        )
        assert (
            abs(q.close_adj.iloc[i + 1] / q.close_adj.iloc[i - 1] - 1 - r.move) < 1e-10
        )
        assert r.STOP == (classify(r.code, r.title) == "stop")
    return {
        "checked": len(e),
        "flagged": int(prices.is_suspended.sum()),
        "maxHalt": int(e.halt.max()),
        "minHalt": int(e.halt.min()),
    }


def summary(x):
    d = x.groupby("day")[["net", "move", "ret", "overnight", *REFS]].mean()
    return {
        "events": len(x),
        "days": len(d),
        "missed": int((x.status == 1).sum()),
        **(d.mean().to_dict() if len(d) else {}),
    }


def run():
    results = json.loads((HERE / "results.json").read_text())["tests"]
    e = pd.read_csv(
        HERE / "events.csv.gz",
        dtype={"code": str, "id": str},
        parse_dates=["day", "date", "buy", "pre", "resume"],
    )
    c = pd.read_csv(HERE / "peers.csv.gz", dtype={"peer": str, "id": str})
    curves = pd.read_csv(HERE / "curves.csv.gz", parse_dates=["date"])
    orders = pd.read_csv(
        HERE / "orders.csv.gz", dtype={"code": str}, parse_dates=["buy", "sell"]
    )
    assert not e.duplicated(["code", "day"]).any() and np.allclose(
        e.id.map(c.groupby("id").net.mean()), e.peer_net, equal_nan=True
    )
    execution, days = independent_returns(orders, curves, results)
    used = e.dropna(subset=REFS)
    out = {"timeline": timeline(e), "execution": execution, "slices": {}}
    for key, r in results.items():
        x = used[used[key]]
        d = x.groupby("day")[["net", *REFS]].mean()
        assert (
            len(x) == r["matched"]
            and len(d) == r["dates"]
            and abs(d.net.mean() - r["net"]) < 1e-10
        )
        for k in REFS:
            y = d[k]
            v = (y - y.mean()).reindex(
                days[(days >= d.index.min()) & (days <= d.index.max())], fill_value=0
            )
            sd = np.sqrt((np.convolve(v, np.ones(31)) ** 2).sum() / 31)
            assert abs(y.sum() / sd - r[k]["t_hac"]) < 1e-7
        out["slices"][key] = {
            name: summary(x[mask])
            for name, mask in [
                ("all", x.ALL),
                ("excluding2015", x.day.dt.year != 2015),
                ("since2019", x.day.dt.year >= 2019),
                ("blocked", x.blocked),
                ("clear", ~x.blocked),
                ("in2015", x.day.dt.year == 2015),
            ]
        }
    (HERE / "audit.json").write_text(json.dumps(out, indent=2, allow_nan=False) + "\n")


if __name__ == "__main__":
    run()
