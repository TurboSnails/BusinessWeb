"""Ten-day, fully cash funded paired trades. UTC throughout."""

import json
from datetime import timedelta

import numpy as np
import pandas as pd
from source319 import COINS, PRIOR, ROOT

# isort: split
from carry300 import compare, holm, windows
from data300 import DAYS, HOURS
from inference300 import blocks, infer

DAY = timedelta(days=1)
HOUR = timedelta(hours=1)


def inputs(coin):
    bars = pd.read_csv(ROOT / "bars.csv.gz", names=["coin", "kind", "ms", "a", "b"])
    bars = bars[bars.coin == coin].copy()
    bars.index = pd.to_datetime(bars.ms, unit="ms")

    def series(kind):
        df = bars.loc[bars.kind == kind, ["a", "b"]].sort_index()
        assert df.index.is_unique and np.isfinite(df).all().all()
        return df

    marks = series("mark")
    fixes = 0
    for patch in json.loads((ROOT / "repairs.json").read_text()):
        if f"/{coin}USDT/" in patch["url"]:
            values = pd.DataFrame(patch["hours"], columns=["ms", "a", "b"])
            values.index = pd.to_datetime(values.ms, unit="ms")
            missing = values.loc[~values.index.isin(marks.index), ["a", "b"]]
            fixes += len(missing)
            marks = pd.concat([marks, missing]).sort_index()
    assert (
        marks.index.equals(HOURS) and (marks.a > 0).all() and (marks.b >= marks.a).all()
    )
    r = series("rate")
    skew = abs(r.index - r.index.round("h")).max().total_seconds()
    assert skew < 60
    r.index = r.index.round("h")
    assert r.index.equals(HOURS[::8]) and (r.a == 8).all()
    cash = r.b * marks.loc[r.index, "a"]
    d = pd.DataFrame(index=DAYS)
    d["mark"] = marks.a.iloc[16::24].values
    d["f"] = r.b.groupby(r.index.normalize()).sum()
    d["cash"] = cash.groupby(cash.index.normalize()).sum()
    d["other"] = d.cash
    d["negative"] = cash.clip(upper=0).groupby(cash.index.normalize()).sum()
    for kind in ("spot", "perp"):
        s = series(kind)
        for key, item in json.loads((ROOT / "fixes.json").read_text()).items():
            if key.startswith(f"{coin}-{kind}-"):
                for ms, a, b in item["rows"]:
                    when = pd.Timestamp(int(ms), unit="ms")
                    if when.minute != 0:
                        continue
                    if when in s.index:
                        np.testing.assert_allclose(
                            s.loc[when].to_numpy(), [float(a), float(b)], rtol=1e-12
                        )
                    else:
                        s.loc[when] = [float(a), float(b)]
        s = s.sort_index()
        for h in (17, 18):
            win = s.reindex(DAYS + h * HOUR)
            d[kind + str(h)] = (win.b / win.a.where(win.a > 0)).values
            d[kind + "Vol" + str(h)] = win.a.values
    stats = {
        "markHours": len(marks),
        "fixed": fixes,
        "rates": len(r),
        "skew": skew,
        "missing": {
            k: list(d.index[d[k].isna()].strftime("%Y-%m-%d"))
            for k in d
            if d[k].isna().any()
        },
    }
    return d, marks.b, cash, stats


def quantity(nav, mark, coin):
    units = 1 if coin == "XRP" else 1000
    return np.floor(nav * 0.35 / mark * units) / units


def orders(z, coin, mode, high, cash):
    start = 18 if mode == "delay" else 17
    mult = 2 if mode == "double" else 1
    nav = 10000.0
    last = DAYS[0] - DAY
    missed = 0
    out = []
    for r in z[z.active].itertuples():
        day = r.Index
        if day <= last:
            continue
        if r.missIn:
            missed += 1
            continue
        assert min(r.vol, r.vol1, r.S, r.P, r.S1, r.P1) > 0 and np.isfinite(r.unit)
        last = day + 10 * DAY
        t0 = day + start * HOUR
        t1 = last + (start + int(r.missOut)) * HOUR
        q = quantity(nav, r.mark, coin)
        assert q > 0
        margin = nav - q * (r.S + mult * r.inFee)
        path = high.loc[t0:t1]
        payments = cash.loc[t0:t1]
        assert len(payments) == 30 and len(path) == 241 + int(r.missOut)
        np.testing.assert_allclose(
            [payments.sum(), path.max()], [r.cash, r.high], atol=1e-9
        )
        earned = payments.reindex(path.index, fill_value=0).cumsum()
        remaining = (margin + q * (r.P - path + earned)) / (q * path)
        bound = (margin + q * (r.P - r.high + r.negative)) / (q * r.high)
        assert bound <= remaining.min() + 1e-10
        pnl = q * (r.basis + r.cash - mult * r.fees)
        out.append(
            {
                "date": str(day.date()),
                "exit": str(last.date()),
                "delayed": bool(r.missOut),
                "quantity": q,
                "initial": nav,
                "pnl": pnl,
                "nav": nav + pnl,
                "funding": q * r.cash,
                "fees": mult * q * r.fees,
                "basis": q * r.basis,
                "reserve": bound,
                "timed": remaining.min(),
                "lowHour": str(remaining.idxmin()),
                "entryShare": q / r.vol,
                "exitShare": q / r.vol1,
                "cost4": nav * (1.04 ** ((t1 - t0) / DAY / 365.25) - 1),
            }
        )
        nav += pnl
    b = pd.DataFrame(out)
    curve = np.r_[10000.0, b.nav]
    used = b[["entryShare", "exitShare"]].max(axis=1)
    res = {
        "n": len(b),
        "missed": missed,
        "delayed": b.delayed.sum(),
        "profit": nav - 10000,
        "minus5": nav - 10000 - b.pnl.nlargest(5).sum(),
        "margin": b.reserve.min(),
        "timed": b.timed.min(),
        "drawdown": (curve / np.maximum.accumulate(curve) - 1).min(),
        "peakShare": used.max(),
        "above1": (used > 0.01).sum(),
        "above100": (used > 1).sum(),
        "entryAbove1": (b.entryShare > 0.01).sum(),
        "exitAbove1": (b.exitShare > 0.01).sum(),
        "funding": b.funding.sum(),
        "fees": b.fees.sum(),
        "basis": b.basis.sum(),
        "after4": b.pnl.sum() - b.cost4.sum(),
        "annual": {},
    }
    for year, g in b.groupby(b.date.str[:4]):
        res["annual"][year] = {
            "n": len(g),
            "profit": g.pnl.sum(),
            "after4": g.pnl.sum() - g.cost4.sum(),
            "peakShare": used.loc[g.index].max(),
        }
    return res, b


def assess(coin, major, idx):
    d, high, cash, stats = inputs(coin)
    first = windows(d, high, 10)
    later = windows(d, high, 10, 18)
    x = first[~first.missIn & ~first.missOut]
    assert x.notna().all().all() and later.notna().all().all()
    assert first.index.equals(major.index)
    active = x[x.active]
    pre = x.index.year < 2023
    net, delta = infer(x, idx)
    stress = {
        "early": compare(x[pre]),
        "late": compare(x[~pre]),
        "drop5": compare(x.drop(active.net.nlargest(5).index)),
        "double": compare(x, "double"),
        "delay": compare(later),
    }
    for y in range(2020, 2027):
        stress["omit" + str(y)] = compare(x[x.index.year != y])
    books = {}
    trades = {}
    for m in ["normal", "double", "delay"]:
        books[m], trades[m] = orders(
            later if m == "delay" else first, coin, m, high, cash
        )
    a = books["normal"]
    gates = {
        "sample": len(active) >= 100
        and min(stress[k]["n"] for k in ("early", "late")) >= 25
        and a["n"] >= 25,
        "size": min(net["mean"], delta["mean"]) >= 0.0005,
        "t": min(net["t"], delta["t"]) >= 3,
        "stable": all(min(c["mean"], c["delta"]) > 0 for c in stress.values()),
        "profit": all(b["profit"] > 0 for b in books.values()) and a["minus5"] > 0,
        "execution": not a["delayed"]
        and all(b["margin"] >= 0.05 for b in books.values()),
    }
    common = major.reindex(active.index)
    comparison = {}
    for label, g in [("both", active[common]), ("alone", active[~common])]:
        comparison[label] = {"days": len(g), "net": g.net.mean() if len(g) else None}
    parts = {
        k: (active[k] * 0.35 / active.mark).mean() for k in ("cash", "basis", "fees")
    }
    parts.update(projected=active.f.mean() * 3.5, win=(active.net > 0).mean())
    result = {
        "sources": stats,
        "base": compare(x),
        "net": net,
        "delta": delta,
        "parts": parts,
        "p": max(net["p"], delta["p"]),
        "stress": stress,
        "accounts": books,
        "gates": gates,
        "shared": comparison,
    }
    return (
        result,
        pd.concat(trades, names=["mode", "order"]),
        pd.concat({"17": first, "18": later}, names=["hour", "day"]),
    )


def main():
    prior = pd.read_csv(PRIOR / "events.csv.gz", parse_dates=["day"])
    major = (
        prior[(prior.hour == 17) & prior.rule.isin(["BTC10", "ETH10"])]
        .groupby("day")
        .active.any()
    )
    idx = blocks()
    results, book, events = {}, {}, {}
    for c in COINS:
        results[c], book[c], events[c] = assess(c, major, idx)
    holm(results)
    for c, v in results.items():
        print(c, v["base"], v["gates"], v["holm"], v["watch"])
    for name, frames in [("orders", book), ("events", events)]:
        pd.concat(frames, names=["coin"]).to_csv(
            ROOT / (name + ".csv.gz"), compression={"method": "gzip", "mtime": 0}
        )
    (ROOT / "results.json").write_text(
        json.dumps(results, allow_nan=False, indent=2, default=lambda x: x.item())
        + "\n"
    )


if __name__ == "__main__":
    main()
