"""Reprice the actual book and decompose the half-month contrast. No strategy imports."""

import gzip
import json
from collections import Counter
from pathlib import Path

import numpy as np
import pandas as pd

HERE = Path(__file__).resolve().parent


def coverage():
    def read(name):
        chunks = json.loads(gzip.decompress((HERE / (name + ".json.gz")).read_bytes()))
        rows = {r["id"]: r for c in chunks for r in c["rows"]}
        return chunks, rows

    a, x = read("initial")
    b, y = read("cross")
    parts, u = read("announcements")
    pages, supp = read("supplement")
    assert x | y | supp == u and all(x[k] == y[k] for k in x.keys() & y.keys())
    assert len(u) == sum(len(p["rows"]) for p in parts)
    unstable = []
    for p in a + b:
        n = len({r["id"] for r in p["rows"]})
        if n != len(p["rows"]) or set(p["counts"]) != {n}:
            unstable.append([p["a"], p["b"], p["counts"], len(p["rows"]), n])

    def months(keys):
        return Counter(u[k]["stamp"][:7] for k in sorted(keys))

    maximum = {}
    for part in a + b + pages:
        lo = pd.Timestamp(part["a"])
        if lo.day == 1 and str((lo + pd.offsets.MonthEnd()).date()) == part["b"]:
            m = part["a"][:7]
            count = max(part["counts"]) if "counts" in part else part["count"]
            maximum[m] = max(maximum.get(m, 0), count)
    assert len(maximum) == 55 and months(u.keys()) == maximum
    return {
        "maxMonthCount": maximum,
        "initial": len(x),
        "cross": len(y),
        "both": len(x.keys() & y.keys()),
        "total": len(u),
        "added": months(u.keys() - (x.keys() | y.keys())),
        "finalMonths": months(u.keys()),
        "firstOnly": months(x.keys() - y.keys()),
        "secondOnly": months(y.keys() - x.keys()),
        "unstable": unstable,
        "emptyFirst": [p["a"] + "~" + p["b"] for p in a if not p["rows"]],
        "crossEmptyRecovered": [
            [
                p["a"],
                p["b"],
                sum(p["a"] <= r["stamp"][:10] <= p["b"] for r in x.values()),
            ]
            for p in b
            if not p["rows"]
            and any(p["a"] <= r["stamp"][:10] <= p["b"] for r in x.values())
        ],
    }


def decomposition(e):
    x = e[e.J].dropna(subset=["style", "industry", "tape"]).copy()
    for k in ["style", "industry", "tape"]:
        x[k + "Ref"] = x.net - x[k]
    x["peerDelta"] = x.net - x.peer_net
    x["pairedOwn"] = x.net.where(x.peer_net.notna())
    fields = [
        "net",
        "style",
        "industry",
        "tape",
        "styleRef",
        "industryRef",
        "tapeRef",
        "pairedOwn",
        "peer_net",
        "peerDelta",
    ]
    d = x.groupby(["E", "day"])[fields].mean().reset_index()
    yr = d.groupby(["E", d.day.dt.year])[fields].mean()
    early = yr.loc[True]
    late = yr.loc[False]
    both = early.index.intersection(late.index)
    change = late.loc[both] - early.loc[both]
    out = {}
    for k in fields:
        valid = change[k].dropna()
        out[k] = {
            "n": len(valid),
            "early": early.loc[valid.index, k].mean(),
            "late": late.loc[valid.index, k].mean(),
            "diff": valid.mean(),
            "positive": int((valid > 0).sum()),
            "byYear": valid.to_dict(),
        }
    return out


def independent_returns(orders, curves, results):
    src = HERE.parents[2] / "research-py/factor-data/cn/prices.parquet"
    raw = pd.read_parquet(
        src,
        columns=["code", "date", "open_adj", "open", "ref_close", "amount"],
        filters=[
            ("date", ">=", pd.Timestamp("2009-10-01")),
            ("date", "<", pd.Timestamp("2023-11-01")),
        ],
    )
    days = pd.DatetimeIndex(sorted(raw.date.unique()))
    q = raw.loc[raw.code.isin(orders.code)].set_index(["date", "code"])
    del raw
    adv = q.amount.unstack().reindex(days).shift().rolling(20, min_periods=10).median()

    def quotes(col):
        quotes = q.reindex(
            pd.MultiIndex.from_arrays([orders[col], orders.code])
        ).reset_index(drop=True)
        amount = adv.to_numpy()[
            days.get_indexer(orders[col]), adv.columns.get_indexer(orders.code)
        ]
        quotes["slip"] = np.select(
            [amount >= 1e9, amount >= 2e8, amount >= 5e7],
            [0.0005, 0.001, 0.002],
            default=0.004,
        )
        return quotes

    b, s = quotes("buy"), quotes("sell")
    assert (
        np.allclose(b.open, orders.raw_open)
        and (orders.raw_open <= orders.budgeted_limit).all()
    )
    assert np.allclose(np.floor(b.ref_close * 1.05 * 100) / 100, orders.budgeted_limit)
    assert (days.get_indexer(orders.sell) - days.get_indexer(orders.buy) >= 10).all()
    shares = (orders.paid / (1.00001 + b.slip) / b.open / 100).round() * 100
    entry = shares * b.open
    cost = entry * (1.00001 + b.slip) + np.maximum(5, 0.00025 * entry)
    gross = entry * s.open_adj / b.open_adj
    tax = np.where(orders.sell < "2023-08-28", 0.001, 0.0005)
    value = gross * (0.99999 - tax - s.slip) - np.maximum(5, 0.00025 * gross)
    assert np.allclose(cost, orders.paid, atol=1e-7, rtol=0)
    error = float(abs(value - cost - orders.pnl).max())
    assert error < 1e-6
    for k, g in orders.groupby("rule"):
        c = curves[curves.rule == k].set_index("date")
        book = results[k]["account"]
        assert book["end_positions"] == 0
        flow = value.loc[g.index].groupby(g.sell).sum().reindex(
            c.index, fill_value=0
        ) - cost.loc[g.index].groupby(g.buy).sum().reindex(c.index, fill_value=0)
        cash = 1e6 + flow.cumsum()
        assert (
            cash.min() >= 0 and np.max(np.abs(cash - c.nav * (1 - c.exposure))) < 0.01
        )
        assert abs(cash.iloc[-1] - book["nav"]) < 0.01
        assert abs((c.nav / c.nav.cummax() - 1).min() - book["maxdd"]) < 1e-10
    return {"orders": len(orders), "maxError": error}, days


def run():
    stats = json.loads((HERE / "results.json").read_text())
    e = pd.read_csv(
        HERE / "events.csv.gz",
        dtype={"code": str, "id": str},
        parse_dates=["day", "date", "buy"],
    )
    orders = pd.read_csv(
        HERE / "orders.csv.gz", dtype={"code": str}, parse_dates=["buy", "sell"]
    )
    curves = pd.read_csv(HERE / "curves.csv.gz", parse_dates=["date"])
    peers = pd.read_csv(HERE / "peers.csv.gz", dtype={"peer": str, "id": str})
    assert not e.duplicated(["code", "period"]).any()
    assert np.allclose(
        e.id.map(peers.groupby("id").net.mean()), e.peer_net, equal_nan=True
    )
    out = {"coverage": coverage(), "contrast": decomposition(e)}
    out["execution"], days = independent_returns(orders, curves, stats["tests"])
    assert (days[days.searchsorted(e.date)] == e.day).all() and (
        days[days.searchsorted(e.date) + 1] == e.buy
    ).all()
    assert (e.E == (e.J & (e.date.dt.day < 16))).all() and (e.L == (e.J & ~e.E)).all()
    out["no2021"] = {}
    for k, r in stats["tests"].items():
        x = e[e[k]].dropna(subset=["style", "industry", "tape"])
        d = x.groupby("day")[["net", "style", "industry", "tape"]].mean()
        assert (
            len(x) == r["matched"]
            and len(d) == r["dates"]
            and abs(d.net.mean() - r["net"]) < 1e-10
        )
        out["no2021"][k] = d.loc[d.index.year != 2021].mean().to_dict()
        for col in ["style", "industry", "tape"]:
            series = d[col]
            v = (series - series.mean()).reindex(
                days[(days >= d.index.min()) & (days <= d.index.max())], fill_value=0
            )
            sd = np.sqrt((np.convolve(v, np.ones(31)) ** 2).sum() / 31)
            assert abs(series.sum() / sd - r[col]["t_hac"]) < 1e-7
    out["clock"] = {}
    for k, x in [("all", e), ("jan", e[e.J])]:

        def summary(w):
            return [
                len(w),
                float(w.groupby("day").net.mean().mean()) if len(w) else None,
            ]

        late = (x.stamp.str[11:19] >= "15:00:00") & ~x.weekend
        out["clock"][k] = {
            "hour00": summary(x[x.stamp.str[11:13] == "00"]),
            "midnight": summary(x[x.midnight]),
            "late": summary(x[late]),
            "other": summary(x[~late]),
            "samePath": int((x.pathGap == 0).sum()),
            "holiday": summary(x[x.weekend]),
        }
    print(out["coverage"], out["execution"], flush=True)
    (HERE / "audit.json").write_text(json.dumps(out, indent=2, allow_nan=False) + "\n")


if __name__ == "__main__":
    run()
