"""OKX replication and three-venue common-window attribution."""

import json
import sys
from datetime import timedelta

import numpy as np
import pandas as pd
from fetch340 import COINS, DAYS, HERE
from panel340 import GZIP
from quotes340 import prices, read

PRIOR = HERE.parent / "short-term-funding-2026-12-27"
BYBIT = HERE.parent / "short-term-bybit-2026-12-27"
sys.path.insert(0, str(PRIOR))
import carry300 as base


def blocks():
    months = DAYS.to_period("M").unique()
    assert base.DAYS.to_period("M").unique()[24:].equals(months)
    starts = np.random.default_rng(340).integers(
        len(months), size=(19999, 9), dtype=np.int32
    )
    return (
        24
        + ((starts[:, :, None] + np.arange(7)) % len(months)).reshape(19999, -1)[
            :, : len(months)
        ]
    )


def account(z, step=0.001, mult=1):
    nav = 10000.0
    end = None
    out = []
    for r in z[z.active].itertuples():
        if end and r.Index <= end:
            continue
        q = np.floor(nav * 0.35 / r.mark * round(1 / step)) / round(1 / step)
        assert q > 0 and r.vol > 0 and r.vol1 > 0 and np.isfinite(r.net)
        end = r.Index + timedelta(days=10)
        pnl = q * (r.cash + r.basis - r.fees * mult)
        reserve = (nav / q - r.S - mult * r.inFee + r.P - r.high + r.negative) / r.high
        interest = nav * (1.04 ** (10 / 365.25) - 1)
        out.append(
            {
                "day": r.Index,
                "exit": end,
                "qty": q,
                "initial": nav,
                "cash": q * r.cash,
                "basis": q * r.basis,
                "fees": q * r.fees * mult,
                "pnl": pnl,
                "after4": pnl - interest,
                "margin": reserve,
                "share": q / min(r.vol, r.vol1),
                "nav": nav + pnl,
            }
        )
        nav += pnl
    return pd.DataFrame(out).set_index("day")


def summary(o):
    nav = np.r_[1e4, o.nav.values]
    return {
        "n": len(o),
        "net": o.pnl.sum(),
        "after4": o.after4.sum(),
        "cash": o.cash.sum(),
        "basis": o.basis.sum(),
        "fees": o.fees.sum(),
        "dd": (nav / np.maximum.accumulate(nav) - 1).min(),
        "margin": o.margin.min(),
        "share": o.share.max(),
        "over": int((o.share > 0.01).sum()),
        "minus5": o.pnl.sum() - o.pnl.nlargest(5).sum(),
        "last": str(o.index[-1].date()),
        "wins": int((o.pnl > 0).sum()),
    }


def matched(z, c):
    both = {"OKX": z}
    for venue, folder in [("Binance", PRIOR), ("Bybit", BYBIT)]:
        x = pd.read_csv(
            folder / "events.csv.gz", parse_dates=["day"], float_precision="round_trip"
        )
        coin = x.rule.eq(c + "10") if venue == "Binance" else x.coin.eq(c)
        both[venue] = x[coin & x.hour.eq(17) & ~x.missIn & ~x.missOut].set_index("day")
    idx = z.index.intersection(both["Binance"].index).intersection(both["Bybit"].index)
    both = {k: x.loc[idx] for k, x in both.items()}
    flags = pd.DataFrame({k: x.active for k, x in both.items()}).rename_axis("day")
    total = flags.sum(axis=1)
    groups = {}
    for k, x in both.items():
        groups[k] = {}
        flags[k + "Net"] = x.net
        for n in range(4):
            g = x[x.active & (total == n)] if n else x[~x.active]
            row = {"n": len(g)}
            if len(g):
                row.update(
                    {
                        key: (g[key] * 0.35 / g.mark).mean()
                        for key in ["cash", "basis", "fees", "unit"]
                    }
                )
            groups[k][str(n)] = row
    return groups, flags, {k: account(x) for k, x in both.items()}


def stress(d, z, o):
    out = {}
    for name, a, b, i, j in [
        ("proxy", "spotProxy17", "perpProxy17", "spotProxy17", "perpProxy17"),
        ("lag", "spot17", "perplate", "spot17", "perplate"),
        ("worst", "spotHi17", "perpLo17", "spotLo17", "perpHi17"),
    ]:
        s, p, s1, p1 = d[a], d[b], d[i].shift(-10), d[j].shift(-10)
        unit = (p - s + s1 - p1 - 0.00115 * (s + s1) - 0.00065 * (p + p1)).loc[
            z.index
        ] + z.cash
        assert unit.notna().all()
        net = unit * 0.35 / z.mark
        pnl = unit.loc[o.index] * o.qty
        o[name] = pnl
        out[name] = {
            "mean": net[z.active].mean(),
            "delta": net[z.active].mean() - net[~z.active].mean(),
            "pnl": pnl.sum(),
        }
    return out


def exact(c):
    x = (
        pd.read_csv(HERE / "minutes.csv.gz", parse_dates=["time"])
        .set_index(["coin", "kind", "time"])
        .loc[c]
    )
    filled = pd.Series(True, index=DAYS)
    for k in ["spot", "perp"]:
        t = prices(x.loc[k]).reindex(DAYS + timedelta(hours=17))
        filled &= t.vwap.notna().values
    return filled & filled.shift(-10, fill_value=False)


def run(c, idx):
    d, h, coverage = read(c)
    frames = {}
    for hour in [17, 18]:
        w = base.windows(d, h, 10, hour)
        bad = w.missIn | w.missOut | w.f.isna()
        assert not w.loc[bad, "active"].any() and bad.sum() == 4
        frames[hour] = w[~bad].copy()
    z = frames[17]
    late = frames[18]
    assert z.index.equals(late.index) and z.notna().all().all()
    net, delta = base.infer(z, idx)
    active = z[z.active]
    pre = z.index.year < 2023
    checks = {
        "early": base.compare(z[pre]),
        "late": base.compare(z[~pre]),
        "drop5": base.compare(z.drop(active.net.nlargest(5).index)),
        "double": base.compare(z, "double"),
        "delay": base.compare(late),
    }
    annual = {}
    for y, g in z.groupby(z.index.year):
        checks["omit" + str(y)] = base.compare(z.drop(g.index))
        annual[str(y)] = (
            base.compare(g) if g.active.any() else {"n": 0, "controlN": len(g)}
        )
    books = {
        "normal": account(z),
        "double": account(z, mult=2),
        "delay": account(late),
        "whole": account(z, 0.01 if c == "BTC" else 0.1),
    }
    groups, flags, common = matched(z, c)
    books.update(common)
    extra = stress(d, z, books["normal"])
    acc = {k: summary(x) for k, x in books.items()}
    normal = acc["normal"]
    gates = {
        "sample": len(active) >= 100
        and min(checks[k]["n"] for k in ["early", "late"]) >= 25
        and normal["n"] >= 25,
        "size": min(net["mean"], delta["mean"]) >= 0.0005,
        "t": min(net["t"], delta["t"]) >= 3,
        "stability": all(min(r["mean"], r["delta"]) > 0 for r in checks.values()),
        "profit": normal["minus5"] > 0
        and all(acc[k]["net"] > 0 for k in ["normal", "double", "delay"]),
        "execution": all(
            acc[k]["margin"] >= 0.05 for k in ["normal", "double", "delay"]
        )
        and not z.loc[books["normal"].index, "missOut"].any(),
    }
    r = {
        "coverage": coverage,
        "rounding": int((z.active != (z.f > 0.00036)).sum()),
        "last": str(active.index[-1].date()),
        "exact": base.compare(z.loc[z.index.intersection(DAYS[exact(c)])]),
        "base": base.compare(z),
        "net": net,
        "delta": delta,
        "p": max(net["p"], delta["p"]),
        "stress": checks,
        "extra": extra,
        "accounts": acc,
        "annual": annual,
        "gates": gates,
        "groups": groups,
        "matched": len(flags),
    }
    return (
        r,
        pd.concat(frames, names=["hour", "day"]),
        pd.concat(books, names=["mode", "day"]),
        flags,
    )


def main():
    idx = blocks()
    results, events, orders, flags = {}, {}, {}, {}
    for c in COINS:
        results[c], events[c], orders[c], flags[c] = run(c, idx)
    base.holm(results)
    for key, frames in [("events", events), ("orders", orders), ("common", flags)]:
        pd.concat(frames, names=["coin"]).to_csv(
            HERE / (key + ".csv.gz"), compression=GZIP
        )
    for c, r in results.items():
        print(c, r["base"], r["gates"], r["holm"], r["watch"])
    (HERE / "results.json").write_text(
        json.dumps(results, indent=2, allow_nan=False, default=lambda x: x.item())
        + "\n"
    )


if __name__ == "__main__":
    main()
