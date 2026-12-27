"""Replay archived orders and compare with equal starting wealth invested in GC001."""

import json
from pathlib import Path

import numpy as np
import pandas as pd

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
CLOCK = ROOT / "short-term-repo-clock-2026-12-26"
IDS = (185, 215, 216, 218, 295, 299, 303, 305, 309, 310, 317, 320, 323, 325, 329)
START, END = "2022-11-14", "2023-09-28"
PRICES = {"early": "H13", "late": "H15", "low": "H13_low"}


def schedule():
    ledger = pd.read_csv(CLOCK / "ledger.csv.gz", index_col="day")
    panel = pd.read_csv(CLOCK / "panel.csv.gz", index_col="day").loc[ledger.index]
    assert (panel.span == ledger.span).all() and (panel.usable == ledger.usable).all()
    for k in ("H13", "H15"):
        assert (panel[k] == ledger[k + "_ticks"]).all()
        assert (net(100, panel[k], panel.span) == ledger[k + "_cents"]).all()
    assert panel.index.is_unique and panel.index.is_monotonic_increasing
    return panel.loc[
        (panel.index >= START) & (panel.usable <= END),
        ["usable", "span", *PRICES.values()],
    ].copy()


def lots(balance):
    # Stabilize binary cancellation at exact multiples. One unit = CNY 1,000.
    return np.maximum(0, np.floor((np.round(balance, 6) - 100) / 1000)).astype("int64")


def net(units, ticks, span):
    # Per unit in cents: 1000 * 100 * ticks / 100000 * days / 365, less one cent.
    return (units * ticks * span + 182) // 365 - units


def replay(curve, orders):
    dates = curve.index
    assert dates.is_unique and dates.is_monotonic_increasing and dates[-1] == END
    assert orders.buy.isin(dates).all() and orders.sell.isin(dates).all()
    assert (orders.sell > orders.buy).all()
    paid = orders.groupby("buy").paid.sum().reindex(dates, fill_value=0)
    sold = (
        orders.eval("paid + pnl", engine="python")
        .groupby(orders.sell)
        .sum()
        .reindex(dates, fill_value=0)
    )
    close = 1e6 + (sold - paid).cumsum()
    error = (close - curve.nav * (1 - curve.exposure)).abs()
    assert error.max() < 0.01, error.idxmax()
    available = close.shift(fill_value=1e6) - paid
    assert available.min() >= 0
    return available, float(error.max())


def account(curve, orders, rates):
    available, err = replay(curve, orders)
    days = curve.loc[START:END].index
    assert days[0] == START and rates.index.isin(days).all()
    assert np.array_equal(
        curve.index[curve.index.get_indexer(rates.index) + 1], rates.usable
    )
    initial = curve.nav.shift()[START]
    position = orders[(orders.buy <= END) & (orders.sell >= START)]
    row = {
        "initial": round(float(initial), 6),
        "orders": len(position),
        "stock": round(float(curve.nav[END] - initial), 6),
    }
    detail = rates.copy()
    for name, balance in (("stock", available.loc[rates.index]), ("cash", initial)):
        units = lots(balance)
        detail[name + "_units"] = units
        for key, col in PRICES.items():
            label = name + "_" + key
            cents = net(units, rates[col], rates.span)
            assert (
                (balance - 1000 * units) * 100
                + cents.cumsum().clip(upper=0).shift(fill_value=0)
                >= units
            ).all()
            detail[label] = cents
            row[label] = int(cents.sum()) / 100
    row["zero"] = round(row["stock"] + row["stock_early"], 6)
    row["mixed"] = round(row["zero"] - row["cash_late"], 6)
    for key in PRICES:
        row[key] = round(row["stock"] + row["stock_" + key] - row["cash_" + key], 6)
    row["bias"] = round(row["cash_early"] - row["cash_late"], 2)
    row["timing"] = round(row["stock_early"] - row["stock_late"], 2)
    return row, detail, err


def summarize(rows):
    df = pd.DataFrame(rows)
    result = {"count": len(df)}
    if df.empty:
        return result
    for key in ("stock", "zero", "mixed", "early", "late", "low", "bias", "timing"):
        v = df[key]
        result[key] = {
            "positive": int((v > 0).sum()),
            "median": round(float(v.median()), 6),
            "lost": int(((v > 0) & (df.early <= 0)).sum()),
        }
    return result


def study():
    reports = json.loads(
        (ROOT.parents[1] / "src/features/short-term-theme/reports.json").read_text()
    )
    rates = schedule()
    rows = []
    details = {}
    calendar = None
    worst = 0
    groups = {}
    for i in IDS:
        path = ROOT / reports[str(i)]["dir"]
        curves = pd.read_csv(path / "curves.csv.gz", index_col="date")
        orders = pd.read_csv(path / "orders.csv.gz")
        assert set(curves.rule) == set(orders.rule)
        for rule, curve in curves.groupby("rule"):
            dates = curve.loc[START:END].index
            if calendar is None:
                calendar = dates
            assert calendar.equals(dates)
            r, d, e = account(curve, orders.loc[orders.rule == rule], rates)
            worst = max(worst, e)
            rows.append(dict(id=i, rule=rule, **r))
            details[(i, rule)] = d
        groups[i] = summarize([r for r in rows if r["id"] == i and r["orders"]])
    active = [r for r in rows if r["orders"]]
    omitted = sorted(set(calendar[:-1]) - set(rates.index))
    result = {
        "days": len(rates),
        "span": int(rates.span.sum()),
        "omitted": omitted,
        "worst_error": worst,
        "all": summarize(rows),
        "active": summarize(active),
        "groups": groups,
        "rows": rows,
    }
    print({k: v for k, v in result.items() if k not in ("rows", "groups")})
    print([r for r in rows if r["id"] == 329 and r["rule"] == "FV"])
    (HERE / "results.json").write_text(
        json.dumps(result, ensure_ascii=False, indent=2, allow_nan=False) + "\n"
    )
    pd.concat(details, names=["study", "rule", "day"]).to_csv(
        HERE / "daily.csv.gz", compression={"method": "gzip", "mtime": 0}
    )


if __name__ == "__main__":
    study()
