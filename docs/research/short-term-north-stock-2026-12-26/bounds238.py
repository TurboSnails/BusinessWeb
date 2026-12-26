"""Supplemental mechanism checks, decided after the main historical tests."""

import numpy as np
import pandas as pd

from run238 import HERE, KEY, direction, lib, rank_only, save, source, write

FIELDS = ["money", "certain", "possible"]


def bounds(b, s, low, high):
    assert (low > 0.005).all() and (high >= low).all()
    lo = low - 0.005
    hi = high + 0.005
    return (
        np.maximum(0, b - 1) / hi - (s + 1) / lo,
        (b + 1) / lo - np.maximum(0, s - 1) / hi,
    )


def enrich():
    raw = source()
    good = direction(raw).signed.notna()
    data = rank_only(raw).merge(
        raw.loc[good, KEY + ["BUY_AMT", "SELL_AMT", "NET_BUY_AMT"]],
        on=KEY,
        validate="one_to_one",
    )
    assert lib.CUT <= pd.Timestamp("2023-11-01")
    tape = pd.read_parquet(
        lib.store.market_dir("cn") / "prices.parquet",
        columns=[
            "date",
            "code",
            "open",
            "high",
            "low",
            "close",
            "ref_close",
            "close_adj",
        ],
        filters=[
            ("date", ">=", pd.Timestamp("2014-10-01")),
            ("date", "<", lib.CUT),
            ("code", "in", data.code.unique().tolist()),
        ],
    )
    days = pd.DatetimeIndex(tape.date.unique()).sort_values()
    assert days.max() < lib.CUT
    tape["i"] = days.get_indexer(tape.date)
    close = tape.pivot(index="i", columns="code", values="close_adj")
    y = data.merge(
        tape.rename(columns={"date": "day"}), on=["code", "day"], validate="one_to_one"
    )
    y = y[(y.low > 0.005) & (y.high >= y.low) & (y.close_adj > 0)].copy()
    y["factor"] = y.close_adj / y.close
    y["ret"] = y.close / y.ref_close - 1
    use = y.i >= 10
    y = y[use].sort_values(["code", "i"]).reset_index(drop=True)
    y["trend"] = (
        y.close_adj / close.to_numpy()[y.i - 10, close.columns.get_indexer(y.code)] - 1
    )
    y["lo"], y["hi"] = bounds(y.BUY_AMT.fillna(0), y.SELL_AMT.fillna(0), y.low, y.high)
    assert (y.hi >= y.lo).all()
    out = y[KEY + ["i", "lo", "hi", "factor", "trend", "ret", "NET_BUY_AMT"]].rename(
        columns={"NET_BUY_AMT": "amount"}
    )
    assert not out.duplicated(["code", "i"]).any()
    return out


def window(x, n, offset):
    d = x.copy()
    g = d.groupby("code")
    ok = g.i.transform(lambda s: s.diff(n - 1).shift(-offset) == n - 1)
    ok &= g.i.shift(-offset).eq(
        d.i + offset
    )  # The next observed rank can be weeks later.
    stable = g.factor.transform(
        lambda s: (s.rolling(n).max() / s.rolling(n).min()).shift(-offset) < 1 + 1e-8
    )
    for k in ["lo", "hi", "amount"]:
        d[k] = g[k].transform(lambda s: s.rolling(n).sum().shift(-offset))
    d["money"] = d.amount > 0
    d["certain"] = d.lo > 0
    d["possible"] = d.hi > 0
    return d[ok & stable].drop(columns=["factor"])


def pairs(x, instant, strict):
    keys = ["code", "year"] + (["candle", "change"] if instant else [])
    controls = {k: g for k, g in x[~x.V].groupby(keys)}
    rows = []
    for k, f in x[x.V].groupby(keys):
        if k not in controls:
            continue
        c = controls[k]
        if len(c) < 5:
            continue
        for r in f.itertuples():
            u = c
            if strict:
                u = c[
                    ((c.ret - r.ret).abs() <= 0.01)
                    & ((c.trend - r.trend).abs() <= 0.03)
                ]
            if len(u) < 5:
                continue
            rows.append(
                {
                    "day": r.day,
                    "code": r.code,
                    "n": len(u),
                    "money": int(r.money),
                    "certain": int(r.certain),
                    "possible": int(r.possible),
                    **{"base_" + m: u[m].mean() for m in FIELDS},
                }
            )
    return pd.DataFrame(rows)


def report(x):
    if x.empty:
        return {"n": 0}
    diff = x.money - x.base_money
    return {
        "n": len(x),
        "codes": x.code.nunique(),
        "money": x.money.mean(),
        "control": x.base_money.mean(),
        "diff": diff.mean(),
        "equal": diff.groupby(x.code).mean().mean(),
        "pre": diff[x.day.dt.year < 2021].mean()
        if (x.day.dt.year < 2021).any()
        else None,
        "post": diff[x.day.dt.year >= 2021].mean()
        if (x.day.dt.year >= 2021).any()
        else None,
        "certain": x.certain.mean(),
        "base_certain": x.base_certain.mean(),
        "low": (x.certain - x.base_possible).mean(),
        "high": (x.possible - x.base_certain).mean(),
    }


def main():
    f = pd.read_csv(
        HERE / "flows.csv.gz", dtype={"code": str, "venue": str}, parse_dates=["day"]
    )
    y = enrich()
    results = {}
    for period, n, off in [("today", 1, 0), ("past", 10, 0), ("future", 5, 5)]:
        w = window(y, n, off)
        d = f.merge(w, on=KEY, validate="one_to_one")
        if period == "today":
            assert (d.signed == d.amount).all()
        if period == "past":
            assert np.allclose(d.total10.dropna(), d.loc[d.total10.notna(), "amount"])
        save(period, d)
        p = pairs(d, period == "today", False)
        s = {}
        for k, z in d.groupby("V"):
            s["hit" if k else "other"] = {
                "n": len(z),
                "codes": z.code.nunique(),
                "money": z.money.mean(),
                "certain": z.certain.mean(),
                "possible": z.possible.mean(),
                "unknown": int((z.possible & ~z.certain).sum()),
                "positive": int(z.certain.sum()),
                "negative": int((~z.possible).sum()),
            }
        s["pairs"] = report(p)
        save("pairs_" + period, p)
        if period == "today":
            q = pairs(d, True, True)
            s["strict"] = report(q)
            save("strict", q)
        results[period] = s
        print(period, s, flush=True)
    write("bounds.json", results)


if __name__ == "__main__":
    main()
