"""Check whether the volume pattern identifies Northbound buying. No trading rules."""

import numpy as np
import pandas as pd

from run238 import HERE, KEY, direction, lib, rank_only, save, source, write


def valid_flows(raw):
    f = direction(raw).merge(rank_only(raw)[KEY], on=KEY, validate="many_to_one")
    return f.dropna(subset=["signed"])


def summarize(d):
    return {
        "n": len(d),
        "codes": d.code.nunique(),
        "days": d.day.nunique(),
        "positive": int((d.signed > 0).sum()),
        "zero": int((d.signed == 0).sum()),
        "rate": d.positive.mean() if len(d) else None,
        "mean_share": d.fraction.mean() if len(d) else None,
        "mean_yuan": d.signed.mean() if len(d) else None,
    }


def both(d):
    return {"hit": summarize(d[d.V]), "other": summarize(d[~d.V])}


def compare(d):
    keys = ["code", "year", "candle", "change"]
    a = (
        d[~d.V]
        .groupby(keys)
        .agg(
            n=("signed", "size"),
            control=("positive", "mean"),
            control_share=("fraction", "mean"),
        )
    )
    out = d[d.V].merge(a[a.n >= 5], on=keys, how="inner", validate="many_to_one")
    out["difference"] = out.positive - out.control
    out["share_diff"] = out.fraction - out.control_share
    return out


def pair_stats(out):
    if not len(out):
        return {"n": 0}
    by_name = out.groupby("code").difference.agg(["sum", "size"])
    n = len(by_name)
    rng = np.random.default_rng(238)
    # Resample whole securities only to show sensitivity to dominant names.
    draws = rng.integers(0, n, (4999, n))
    ratio = by_name["sum"].to_numpy()[draws].sum(axis=1) / by_name["size"].to_numpy()[
        draws
    ].sum(axis=1)
    return {
        "n": len(out),
        "codes": n,
        "hit": out.positive.mean(),
        "control": out.control.mean(),
        "difference": out.difference.mean(),
        "share_diff": out.share_diff.mean(),
        "name_equal": out.groupby("code").difference.mean().mean(),
        "interval": np.quantile(ratio, [0.025, 0.975]).tolist(),
    }


def amount_window(a):
    a = a.sort_values(["code", "t"]).copy()
    full = a.groupby("code").t.diff(9) == 9
    a["total10"] = (
        a.groupby("code").signed.transform(lambda v: v.rolling(10).sum()).where(full)
    )
    return a


def news(raw):
    refs = [
        (
            "2020-07-02",
            {
                "000568": 8.52,
                "600519": 7.3,
                "600031": 5.78,
                "300059": -7.68,
                "000858": -4.52,
                "600036": -3.62,
            },
            0.005,
        ),
        (
            "2020-07-06",
            {
                "601318": 10.05,
                "000651": 6.42,
                "600519": 6.28,
                "300059": -3.77,
                "300750": -3.12,
                "601166": -2.51,
            },
            0.005,
        ),
        ("2023-08-10", {"300750": 4.839, "600519": -9.746}, 0.0005),
    ]
    rows = []
    for day, values, precision in refs:
        z = raw[raw.day == day].set_index("code")
        for code, amt in values.items():
            actual = float(z.loc[code, "NET_BUY_AMT"]) / 1e8
            eps = 0.05 if (day, code) == ("2020-07-02", "600519") else precision
            rows.append(
                {
                    "code": code,
                    "day": day,
                    "news": amt,
                    "feed": actual,
                    "agree": abs(actual - amt) < eps,
                }
            )
    return rows


def main():
    a = pd.read_csv(
        HERE / "events.csv.gz", dtype={"code": str, "venue": str}, parse_dates=["day"]
    )
    raw = source()
    flows = valid_flows(raw)
    assert lib.CUT <= pd.Timestamp("2023-11-01")
    tape = pd.read_parquet(
        lib.store.market_dir("cn") / "prices.parquet",
        columns=["date", "code", "open", "close", "ref_close"],
        filters=[
            ("date", ">=", pd.Timestamp("2015-01-01")),
            ("date", "<", lib.CUT),
            ("code", "in", a.code.unique().tolist()),
        ],
    )
    a = a.merge(
        tape.rename(columns={"date": "day"}), on=["day", "code"], validate="one_to_one"
    )
    a["year"] = a.day.dt.year
    a["candle"] = np.sign(a.close - a.open)
    a["change"] = np.sign(a.close - a.ref_close)
    z = a[a.pattern_valid].merge(flows, on=KEY, validate="one_to_one")
    z = z[
        KEY + ["t", "V", "candle", "change", "year", "signed", "fraction", "one_side"]
    ].copy()
    z["positive"] = (z.signed > 0).astype(int)
    out = compare(z.dropna(subset=["change", "candle"]))
    # Window formation precedes eligibility screening and uses A-share, not Connect, sessions.
    cal = pd.DatetimeIndex(
        pd.read_csv(HERE / "curves.csv.gz", usecols=["day"]).day.unique()
    ).sort_values()
    b = flows[flows.day >= cal.min()].copy()
    b["t"] = cal.get_indexer(b.day)
    assert b.t.min() >= 0 and not b.duplicated(["code", "t"]).any()
    seq = amount_window(b)
    z = z.merge(seq[KEY + ["total10"]], on=KEY, validate="one_to_one")
    y = z.dropna(subset=["total10"]).copy()
    y["positive"] = (y.total10 > 0).astype(int)
    y["signed"] = y.total10
    y["fraction"] = np.nan
    sums = both(y)
    for group in sums.values():
        del group["mean_share"]
    check = news(raw)
    data = {
        "input": len(a),
        "valid": int(a.pattern_valid.sum()),
        "checked": len(z),
        "one_side": int(z.one_side.sum()),
        "missing_sign": int(z.change.isna().sum()),
        "raw": both(z),
        "paired": pair_stats(out),
        "year": {y: pair_stats(g) for y, g in out.groupby("year")},
        "venue": {v: pair_stats(g) for v, g in out.groupby("venue")},
        "ten_day": sums,
        "news": check,
    }
    save("flows", z)
    save("pairs", out)
    write("direction.json", data)
    print(data["raw"], data["paired"], data["ten_day"])
    print("mismatches", [i for i in check if not i["agree"]])


if __name__ == "__main__":
    main()
