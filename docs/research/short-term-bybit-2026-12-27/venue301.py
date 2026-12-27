"""L-301 paired exchange replication. No parameter search."""

import json
import sys
from datetime import timedelta

import numpy as np
import pandas as pd

from panel301 import COINS, DAYS, HERE, build, source

PRIOR = HERE.parent / "short-term-funding-2026-12-27"
sys.path.insert(0, str(PRIOR))
# isort: split
import carry300 as base

YEARS = (DAYS[-1] - DAYS[0]).days / 365.25


def blocks():
    # L-300 stores scores starting in March 2020. Never draw its first 17 months.
    months = DAYS.to_period("M").unique()
    offset = len(base.DAYS.to_period("M").unique()) - len(months)
    assert len(months) == 64 and base.DAYS.to_period("M").unique()[offset:].equals(
        months
    )
    shifts = np.random.default_rng(301).integers(
        len(months), size=(19999, 10), dtype=np.int32
    )
    return (
        offset
        + ((shifts[:, :, None] + np.arange(7, dtype=np.int32)) % len(months)).reshape(
            19999, -1
        )[:, : len(months)]
    )


def local(c, z):
    spec = json.loads((HERE / "specs.json").read_text())[c + "linear"]["lot"]
    scale = round(1 / float(spec["qtyStep"]))
    rows = []
    capital = 10000.0
    done = None
    for r in z[z.active].itertuples():
        if r.missIn or (done and r.Index <= done):
            continue
        q = np.floor(capital * 0.35 * scale / r.mark) / scale
        assert q >= float(spec["minOrderQty"]) and q * r.P >= float(
            spec["minNotionalValue"]
        )
        fee = q * (0.00115 * (r.S + r.S1) + 0.0007 * (r.P + r.P1))
        pnl = q * (r.cash + r.basis) - fee
        done = r.Index + timedelta(days=10)
        rows.append(
            {
                "date": str(r.Index.date()),
                "exit": str(done.date()),
                "delayed": r.missOut,
                "quantity": q,
                "initial": capital,
                "pnl": pnl,
                "funding": q * r.cash,
                "basis": q * r.basis,
                "fees": fee,
                "reserve": (
                    capital / q
                    - r.S
                    - 0.00115 * r.S
                    - 0.0007 * r.P
                    + r.P
                    - r.high
                    + r.negative
                )
                / r.high,
                "volumeShare": q / min(r.vol, r.vol1),
                "nav": capital + pnl,
            }
        )
        capital += pnl
    return pd.DataFrame(rows)


def summarize(book):
    nav = np.r_[10000.0, book.nav]
    result = {
        "n": len(book),
        "profit": nav[-1] - 10000,
        "cagr": (nav[-1] / 10000) ** (1 / YEARS) - 1,
        "cashGap": nav[-1] - 10000 * 1.04**YEARS,
        "drawdown": (nav / np.maximum.accumulate(nav) - 1).min(),
        "participation": book.volumeShare.max(),
        "margin": book.reserve.min(),
        "missExit": int(book.delayed.sum()),
    }
    for key, start in [("all", "2021"), ("since23", "2023"), ("since25", "2025")]:
        g = book[book.date >= start]
        carry = (
            g.initial * (1.04 ** ((10 + g.delayed.astype(float) / 24) / 365.25) - 1)
        ).sum()
        result[key] = {
            "n": len(g),
            "net": g.pnl.sum(),
            "after4": g.pnl.sum() - carry,
            "fees": g.fees.sum(),
            "cash": g.funding.sum(),
            "basis": g.basis.sum(),
        }
    return result


def group(d):
    if not len(d):
        return {"n": 0}
    return {
        "n": len(d),
        **{k: (0.35 * d[k] / d.mark).mean() for k in ["cash", "basis", "fees", "unit"]},
    }


def same(a, b):
    assert a.index.equals(b.index)
    good = ~(a.missIn | a.missOut | b.missIn | b.missOut)
    x, y = a[good], b[good]
    cells = {}
    for k, mask in [
        ("both", x.active & y.active),
        ("bybit", x.active & ~y.active),
        ("binance", ~x.active & y.active),
        ("neither", ~x.active & ~y.active),
    ]:
        cells[k] = {"bybit": group(x[mask]), "binance": group(y[mask])}
    return {
        "matched": len(x),
        "bybit": base.compare(x),
        "binance": base.compare(y),
        "groups": cells,
    }


def run():
    x = source()
    old = pd.read_csv(PRIOR / "events.csv.gz", parse_dates=["day"])
    idx = blocks()
    results, events, orders = {}, {}, {}
    for c in COINS:
        d, high, coverage = build(c, x)
        r, book, evt = base.test(d, high, 10, idx)
        z = evt.loc["17"]
        r["coverage"] = coverage
        r["last"] = str(z.index[z.active][-1].date())
        a = old[
            (old.rule == c + "10") & (old.hour == 17) & (old.day >= DAYS[0])
        ].set_index("day")
        r["same"] = same(z, a)
        cases = {m: book.loc[m] for m in ["normal", "double", "delay"]}
        cases["local"] = local(c, z)
        cases["binance"] = base.account(a, 10)[0]
        for mode, b in cases.items():
            acc = r["accounts"].setdefault(mode, {})
            acc.update(summarize(b))
        results[c] = r
        orders[c] = pd.concat(cases, names=["mode", "order"])
        events[c] = evt
    base.holm(results)
    for n, dct in [("orders", orders), ("events", events)]:
        pd.concat(dct, names=["coin"]).to_csv(
            HERE / (n + ".csv.gz"), compression={"method": "gzip", "mtime": 0}
        )
    (HERE / "results.json").write_text(
        json.dumps(results, allow_nan=False, indent=2, default=lambda x: x.item())
        + "\n"
    )
    for c, r in results.items():
        print(c, r["base"], r["net"], r["delta"], r["gates"], r["holm"], r["watch"])


if __name__ == "__main__":
    run()
