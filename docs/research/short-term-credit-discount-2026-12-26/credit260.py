"""Frozen NAV/market price study. Orders use only lagged data."""

import json
import math
from statistics import mean

import numpy as np
import pandas as pd

from fetch260 import HERE, OLD, read, write

CAP = 100000.0
FEE = 0.0005


def panel(data):
    ds = sorted(data["market"])
    assert ds == [
        d
        for d in read(OLD / "calendar.json.gz")["days"]["XNYS"]
        if ds[0] <= d <= ds[-1]
    ]
    df = pd.DataFrame(
        [data["market"][d] for d in ds],
        columns=["open", "close", "high", "low", "volume"],
    )
    df[["nav", "units"]] = [data["hist"][d] for d in ds]
    assert df.notna().all().all() and df.min().min() > 0
    assert (df.low <= df[["open", "close"]].min(axis=1)).all() and (
        df.high >= df[["open", "close"]].max(axis=1)
    ).all()
    df["day"] = ds
    df["cash"] = [data["div"].get(d, 0) for d in ds]
    df["year"] = df.day.str[:4].astype(int)
    df["spread"] = df.close / df.nav - 1
    hist = df.spread.shift(1).rolling(252, min_periods=240)
    df["q05"] = hist.quantile(0.05)
    df["q95"] = hist.quantile(0.95)
    df["D"] = (df.spread < 0) & (df.spread < df.q05)
    df["R"] = df.D & (df.units < df.units.shift())
    df["P"] = (df.spread > 0) & (df.spread > df.q95)
    df["r5"] = (df.close + df.cash.rolling(5).sum()) / df.close.shift(5) - 1
    df["vol20"] = ((df.close + df.cash) / df.close.shift() - 1).rolling(20).std()
    df["eligible"] = df.q05.notna() & df.close.shift(-7).notna()
    for key in ["r5", "vol20"]:
        df[key + "_rank"] = (
            df[key].where(df.eligible).groupby(df.year).rank()
        )  # Common year denominator cancels. Keep half ranks for exact ties.
    for lag, label in [(0, "g"), (1, "delayed")]:
        price = df.close.shift(-6 - lag) / df.open.shift(-2 - lag)
        income = df.cash.rolling(4).sum().shift(-6 - lag) / df.open.shift(-2 - lag)
        df[label] = price + income - 1
        # Selling costs apply only to the sale proceeds, never to cash distributions.
        df[label + "_net"] = (price * (1 - FEE) + income) / (1 + FEE) - 1
        if not lag:
            df["double_net"] = (price * (1 - 2 * FEE) + income) / (1 + 2 * FEE) - 1
    return df


def mechanism(df, i):
    a = df.iloc[i]
    res = {}
    for step in [1, 6]:
        b = df.iloc[i + step]
        cash = df.cash.iloc[i + 1 : i + step + 1].sum()
        gap = ((b.close - b.nav) - (a.close - a.nav)) / a.close
        nav = (b.nav - a.nav + cash) / a.close
        market = (b.close - a.close + cash) / a.close
        assert math.isclose(market, nav + gap, abs_tol=1e-12)
        res.update(
            {
                f"gap{step}": float(gap),
                f"nav{step}": float(nav),
                f"market{step}": float(market),
                f"narrow{step}": int(abs(b.spread) < abs(a.spread)),
            }
        )
    res["missed"] = float(
        (df.open.iloc[i + 2] + df.cash.iloc[i + 1 : i + 3].sum()) / a.close - 1
    )
    return res


def events(k, df, rule):
    ids = df.index[df.eligible & df[rule]]
    pool = df[df.eligible & ~df[rule]]
    out = []
    for i in ids:
        a = df.iloc[i]
        year = pool[pool.year == a.year]
        distance = (year.r5_rank - a.r5_rank) ** 2 + (
            year.vol20_rank - a.vol20_rank
        ) ** 2
        matched = year.loc[distance.sort_values(kind="stable").index[:20]]
        assert len(matched) == 20
        A = year.g.mean()
        B = matched.g.mean()
        item = dict(
            code=k,
            rule=rule,
            i=int(i),
            day=a.day,
            buy=df.day[i + 2],
            sell=df.day[i + 6],
            spread=float(a.spread),
            threshold=float(a.q95 if rule == "P" else a.q05),
            units=float(a.units),
            prev_units=float(df.units[i - 1]),
            gross=float(a.g),
            net=float(a.g_net),
            A=float(A),
            B=float(B),
            diff_A=float(a.g_net - A),
            diff_B=float(a.g_net - B),
            double_B=float(a.double_net - B),
            delay_B=float(a.delayed_net - matched.delayed.mean()),
            matched=" ".join(matched.day),
            no_red=None,
            **mechanism(df, i),
        )
        if rule == "R":
            no_red = year[year.D]
            if len(no_red):
                item["no_red"] = float(a.g_net - no_red.g.mean())
        out.append(item)
    return out


def account(k, rule, df, ev):
    cash = peak = CAP
    qty = 0
    dd = 0.0
    exit_at = -1
    mapping = {x["i"] + 2: x for x in ev}
    begin = int(df.index[df.eligible][0]) + 2
    curve = []
    for t in range(begin, len(df)):
        d = df.iloc[t]
        if qty:
            cash += d.cash * qty
        if t in mapping:
            rec = mapping[t]
            rec.update(
                status="overlap", qty=0, profit=0.0, buy_share=0.0, sell_share=0.0
            )
            if not qty:
                limit = df.close[t - 1] * 1.05
                qty = int(cash // (limit * (1 + FEE))) if d.open <= limit else 0
                if qty:
                    initial = cash
                    cash -= qty * d.open * (1 + FEE)
                    assert cash >= -1e-7
                    active = rec
                    exit_at = t + 4
                    rec.update(
                        status="filled", qty=qty, buy_share=float(qty / d.volume)
                    )
                else:
                    rec.update(status="skip")
        if t == exit_at:
            cash += qty * d.close * (1 - FEE)
            active.update(
                profit=float(cash - initial), sell_share=float(qty / d.volume)
            )
            qty = 0
        nav = float(cash + qty * d.close)
        peak = max(peak, nav)
        dd = min(dd, nav / peak - 1)
        curve.append(nav)
    assert qty == 0
    elapsed = (
        pd.Timestamp(df.day.iloc[-1]) - pd.Timestamp(df.day.iloc[begin])
    ).days / 365.25
    filled = [x for x in ev if x["status"] == "filled"]
    assert abs(cash - CAP - sum(x["profit"] for x in filled)) < 1e-6
    return {
        "n": len(filled),
        "skipped": sum(x["status"] == "skip" for x in ev),
        "overlap": sum(x["status"] == "overlap" for x in ev),
        "profit": float(cash - CAP),
        "drop5": sum(sorted(x["profit"] for x in filled)[:-5]),
        "cagr": float((cash / CAP) ** (1 / elapsed) - 1),
        "mdd": dd,
        "volume": max(max(x["buy_share"], x["sell_share"]) for x in filled),
        "first_day": df.day[begin],
        "last_day": df.day.iloc[-1],
    }, curve


def inference(ev, key, ncalendar):
    vals = np.array([a[key] for a in ev])
    mu = vals.mean()
    ids = np.array([a["i"] for a in ev])
    z = np.zeros(ncalendar)
    z[ids] = vals - mu
    v = z @ z + 2 * sum((1 - lag / 21) * (z[lag:] @ z[:-lag]) for lag in range(1, 21))
    hac = sum(vals) / math.sqrt(v)
    years = np.array([int(x["day"][:4]) for x in ev])
    names, indices = np.unique(years, return_inverse=True)
    n = len(names)
    yearly = np.bincount(indices, weights=vals)
    residual = np.bincount(indices, weights=vals - mu)
    cl = sum(vals) / math.sqrt(n / (n - 1) * (residual @ residual))
    if n <= 20:
        # All sign flips by accumulating the subset sums.
        sums = np.array([0.0])
        for a in yearly:
            sums = np.concatenate([sums + a, sums - a])
        p = float(np.mean(sums >= yearly.sum() - 1e-12))
    else:
        rng = np.random.default_rng(260)
        sums = (2 * rng.integers(0, 2, size=(99999, n)) - 1) @ yearly
        p = (1 + int(np.sum(sums >= yearly.sum() - 1e-12))) / 100000
    return {
        "years": n,
        "hac": float(hac),
        "cluster": float(cl),
        "t": float(min(hac, cl)),
        "p": p,
    }


def summarize(df, ev, acct):
    a = {
        k: mean(x[k] for x in ev)
        for k in (
            "gross",
            "net",
            "A",
            "B",
            "diff_A",
            "diff_B",
            "double_B",
            "delay_B",
            "market1",
            "nav1",
            "gap1",
            "market6",
            "nav6",
            "gap6",
            "missed",
            "narrow1",
            "narrow6",
        )
    }
    a.update(
        n=len(ev),
        wins=sum(x["net"] > 0 for x in ev),
        first=ev[0]["day"],
        last=ev[-1]["day"],
        account=acct,
        drop5=mean(sorted(x["diff_B"] for x in ev)[:-5]),
        nored_n=sum(x["no_red"] is not None for x in ev),
    )
    if a["nored_n"]:
        a["nored_diff"] = mean(x["no_red"] for x in ev if x["no_red"] is not None)
    for name, f in [
        ("early", lambda y: y < "2016"),
        ("late", lambda y: y >= "2016"),
        ("excrisis", lambda y: y not in ["2008", "2020"]),
    ]:
        sub = [x for x in ev if f(x["day"][:4])]
        a[name] = mean(x["diff_B"] for x in sub) if sub else None
        a[name + "_count"] = len(sub)
    a["testA"] = inference(ev, "diff_A", len(df))
    a["testB"] = inference(ev, "diff_B", len(df))
    a["p"] = max(a["testA"]["p"], a["testB"]["p"])
    return a


def passed(s):
    return (
        s["n"] >= 100
        and s["account"]["n"] >= 60
        and s["testA"]["t"] >= 3
        and s["testB"]["t"] >= 3
        and s["holm"] <= 0.05
        and min(s["account"][k] for k in ("profit", "drop5")) > 0
        and all(
            s[k] is not None and s[k] > 0
            for k in [
                "net",
                "diff_A",
                "diff_B",
                "early",
                "late",
                "drop5",
                "excrisis",
                "double_B",
                "delay_B",
            ]
        )
    )


def main():
    stats = {}
    trades = []
    curves = {}
    mismatch = []
    annual = []
    for k, data in read(HERE / "data.json.gz").items():
        df = panel(data)
        for d in sorted(set(data["div"]) | set(data["yahoo_cash"])):
            a = data["div"].get(d)
            b = data["yahoo_cash"].get(d)
            if abs((a or 0) - (b or 0)) > 0.001:
                mismatch.append({"code": k, "day": d, "issuer": a, "yahoo": b})
        for rule in "DRP":
            name = k + "-" + rule
            ev = events(k, df, rule)
            ac, curve = account(k, rule, df, ev)
            curves[name] = curve
            stats[name] = summarize(df, ev, ac)
            trades.extend(ev)
            for y in sorted({x["day"][:4] for x in ev}):
                sub = [x for x in ev if x["day"][:4] == y]
                annual.append(
                    {
                        "rule": name,
                        "year": y,
                        "n": len(sub),
                        "net": mean(x["net"] for x in sub),
                        "diff_B": mean(x["diff_B"] for x in sub),
                        "profit": sum(x["profit"] for x in sub),
                    }
                )
    p = 0
    for i, key in enumerate(sorted(stats, key=lambda k: stats[k]["p"])):
        a = stats[key]
        p = max(p, a["p"] * (6 - i))
        a["holm"] = min(1.0, p)
        a["watch"] = passed(a)
    for k, a in stats.items():
        print(
            k,
            a["n"],
            a["account"]["n"],
            *[
                round(100 * a[x], 4)
                for x in [
                    "net",
                    "diff_A",
                    "diff_B",
                    "early",
                    "late",
                    "excrisis",
                    "drop5",
                    "double_B",
                    "delay_B",
                ]
            ],
            round(a["testB"]["t"], 2),
            a["holm"],
            a["watch"],
        )
    (HERE / "results.json").write_text(
        json.dumps(stats, indent=2, allow_nan=False) + "\n"
    )
    write("events.csv", trades)
    write("annual.csv", annual)
    write("disagreements.csv", mismatch)
    from fetch260 import archive

    archive("curves.json.gz", curves)


if __name__ == "__main__":
    main()
