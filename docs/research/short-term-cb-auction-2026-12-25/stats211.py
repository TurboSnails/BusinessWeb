"""Matched same-session controls and order-level attribution in yuan."""

import numpy as np
import pandas as pd

from fetch211 import FROM, HERE, write


def estimate(x):
    days = x.groupby("entry")[["opening", "delayed"]].mean()
    days["change"] = days.delayed - days.opening
    months = pd.period_range("2023-09", "2026-11", freq="M").astype(str)
    sums = (
        days.groupby(days.index.str[:7]).sum().reindex(months, fill_value=0).to_numpy()
    )
    sizes = (
        days.groupby(days.index.str[:7]).size().reindex(months, fill_value=0).to_numpy()
    )
    assert sizes.sum() == len(days)
    n = len(months)
    starts = np.random.default_rng(211).integers(n, size=(10000, (n + 2) // 3))
    idx = ((starts[:, :, None] + np.arange(3)) % n).reshape(10000, -1)[:, :n]
    counts = sizes[idx].sum(axis=1)
    nonempty = counts > 0
    draws = sums[idx[nonempty]].sum(axis=1) / counts[nonempty, None]
    ci = np.quantile(draws, [0.025, 0.975], axis=0)
    return {
        "n": len(x),
        "dates": len(days),
        "draws": int(nonempty.sum()),
        "means": days.mean().to_dict(),
        "ci": {col: ci[:, i].tolist() for i, col in enumerate(days.columns)},
        "positive": int((days.delayed > 0).sum()),
        "target": x.groupby("entry")[["original", "shift"]].mean().mean().to_dict(),
        "control": x.groupby("entry")[["control_original", "control_shift"]]
        .mean()
        .mean()
        .to_dict(),
        "drop_top5": float(days.delayed.sum() - days.delayed.nlargest(5).sum())
        / (len(days) - 5),
    }


def matched(x):
    x = x[x.control_shift.notna()].copy()
    x["opening"] = x.original - x.control_original
    x["delayed"] = x["shift"] - x.control_shift
    return estimate(x)


def impacts(z):
    f = z[z.allowed.eq(True)]
    lost = z[~z.allowed.eq(True)]
    buy = (f.buy_only - f.pnl).sum()
    sell = (f.sell_only - f.pnl).sum()
    assert abs(buy + sell - lost.pnl.sum() - (z.both - z.pnl).sum()) < 1e-5
    return {
        "n": len(z),
        "filled": len(f),
        "pnl": z.pnl.sum(),
        "both": z.both.sum(),
        "missed": lost.pnl.sum(),
        "buy": buy,
        "sell": sell,
    }


def sizes(x):
    return {
        "median": x.median(),
        "max": x.max(),
        "above1": int((x > 0.01).sum()),
        "above5": int((x > 0.05).sum()),
    }


def totals(x):
    z = x[x.status == "ok"]
    out = dict(
        impacts(z),
        total=len(x),
        all=x.pnl.sum(),
        excluded=x[x.status != "ok"].pnl.sum(),
        status=x.status.value_counts().to_dict(),
        timing=x.timing.value_counts().to_dict(),
        dates=int(z.entry.nunique()),
        annual={str(y): impacts(v) for y, v in z.groupby(z.entry.str[:4])},
        volume={s: sizes(z[s + "_share"]) for s in ["buy", "sell"]},
        buy_only=z.buy_only.sum(),
        sell_only=z.sell_only.sum(),
        worst=z.worst.sum(),
    )
    for col in ["both", "pnl"]:
        series = z.groupby("entry")[col].sum()
        out[f"{col}_ex5"] = series.sum() - series.nlargest(5).sum()
        out[f"{col}_best"] = series.nlargest(5).to_dict()
    for pct in (1, 5):
        n = z[f"qty{pct}"]
        out[f"limit{pct}"] = {
            "profit": z[f"limited{pct}"].sum(),
            "shrunk": int(((n < z.qty) & z.allowed.eq(True)).sum()),
            "shares": int(n.sum()),
        }
    if x.scale.iloc[0] == 60:
        out["paired"] = matched(z)
    return out


def main():
    t = pd.read_csv(HERE / "targets.csv", dtype={"code": str})
    results = {}
    for scale in FROM:
        results[str(scale)] = {
            leg: totals(t[(t.scale == scale) & t.leg.isin(list(leg))])
            for leg in ["R", "M", "MR"]
        }
    write(HERE / "results.json", results)


if __name__ == "__main__":
    main()
