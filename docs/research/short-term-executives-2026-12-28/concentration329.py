"""Unchanged full trades, post hoc checks of event concentration and quote coverage."""

import gzip
import json
from pathlib import Path

import pandas as pd

P = Path(__file__).resolve().parent


def impact(e, orders, k):
    u = e[e[k]].dropna(subset=["industry", "style", "tape"])
    d = (
        u.groupby("day")[["net", "industry"]]
        .mean()
        .sort_values("net", ascending=False, kind="stable")
    )
    b = orders.loc[orders.rule == k].sort_values("pnl", ascending=False)
    flagged = u.title.str.contains(
        "评级|资信|受托管理|关注公告|债券|中诚信|联合信用|东方金诚"
    )
    return {
        "bestDates": d.index[:2].tolist(),
        "bestCodes": b.code.iloc[:2].tolist(),
        "noOne": d.iloc[1:].mean().to_dict(),
        "noTwo": d.iloc[2:].mean().to_dict(),
        "accountMinusOne": b.pnl.iloc[1:].sum(),
        "accountMinusTwo": b.pnl.iloc[2:].sum(),
        "ratings": int(flagged.sum()),
        "exRating": u[~flagged]
        .groupby("day")[["net", "industry"]]
        .mean()
        .mean()
        .to_dict(),
    }


def compare(c, v):
    z = pd.DataFrame(
        v, columns=["date", "time", "open", "high", "low", "close", "volume", "amount"]
    )
    for k in ["open", "high", "low", "close", "volume", "amount"]:
        z[k] = pd.to_numeric(z[k])
    days = z.date.unique()
    assert days[-1] < "2023-11-01" and days[0] >= "2020-01-01"
    tape = pd.read_parquet(
        P.parents[2] / "research-py/factor-data/cn/prices.parquet",
        filters=[
            ("date", ">=", pd.Timestamp(days[0])),
            ("date", "<=", pd.Timestamp(days[-1])),
            ("code", "=", c),
        ],
        columns=["date", "open", "high", "low", "close", "ref_close", "volume"],
    )
    tape = tape.sort_values("date")
    assert list(tape.date.dt.strftime("%Y-%m-%d")) == list(days)
    rows = []
    for d, r in zip(days, tape.itertuples(), strict=True):
        a = z[z.date == d]
        assert len(a) == 48 and a.time.is_monotonic_increasing and a.time.is_unique
        o = a.iloc[0]
        assert o.time[8:12] == "0935"
        rows.append(
            {
                "day": d,
                "open": o.open,
                "high": o.high,
                "low": o.low,
                "volume": int(o.volume),
                "dayLow": a.low.min(),
                "dayHigh": a.high.max(),
                "dayVol": int(a.volume.sum()),
                "dailyOpen": r.open,
                "volumeDiff": int(a.volume.sum() - r.volume),
                "closeOK": bool(a.close.iloc[-1] == r.close),
                "highOK": bool(a.high.max() == r.high),
                "lowOK": bool(a.low.min() == r.low),
                "reference": r.ref_close,
            }
        )
    return rows


def run():
    e = pd.read_csv(P / "events.csv.gz", dtype={"code": str})
    b = pd.read_csv(P / "orders.csv.gz", dtype={"code": str})
    keys = json.loads((P / "results.json").read_text())["tests"]
    minute = json.loads(gzip.decompress((P / "minutes.json.gz").read_bytes()))
    return {
        "rules": {k: impact(e, b, k) for k in keys},
        "tape": {c: compare(c, v) for c, v in minute.items()},
    }


if __name__ == "__main__":
    out = run()
    (P / "concentration.json").write_text(
        json.dumps(out, allow_nan=False, indent=2) + "\n"
    )
    print(out["rules"]["FV"])
    for c, q in out["tape"].items():
        print(
            c,
            len(q),
            sum(r["open"] == r["dailyOpen"] for r in q),
            sum(r["volumeDiff"] == 0 for r in q),
            sum(r["closeOK"] and r["highOK"] and r["lowOK"] for r in q),
        )
        for r in q[10:]:
            print(r["day"], r["open"], r["high"], r["dayHigh"], r["volumeDiff"])
