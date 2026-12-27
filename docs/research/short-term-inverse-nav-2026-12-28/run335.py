"""Peak-to-trough comparisons with chronologically ordered observations."""

import json

import numpy as np
import pandas as pd
from nav335 import HERE, book, funding, paths, prices

LABELS = ["settled", "hour", "mark", "active", "sale", "stress"]


def stamp(t):
    return t.strftime("%Y-%m-%d %H:%M")


def snap(d, i):
    row = d.iloc[i]
    result = {
        "time": stamp(d.index[i]),
        "phase": row.stage,
        "trade": bool(row.filled),
        "zero": bool(row.zero),
        "order": int(row.order),
    }
    for k in [
        "spot",
        "perp",
        "reference",
        "face",
        "balance",
        "cash",
        "funding",
        "delta",
        "high",
        "low",
        "sale",
        "mark",
    ]:
        result[k] = float(row[k]) if pd.notna(row[k]) else None
    return result


def draw(d, mode):
    # Include the opening balance even if the first trade immediately loses.
    ix = d.index
    if mode == "settled":
        use = d.end.to_numpy()
    elif mode == "hour":
        use = (ix.minute == 59) | d.end.to_numpy()
    else:
        use = np.ones(len(ix), dtype=bool)
    col = mode if mode in ("sale", "active") else "mark"
    hi = d["high" if mode == "stress" else col].to_numpy()
    lo = d["low" if mode == "stress" else col].to_numpy()
    good = np.flatnonzero(use & np.isfinite(hi) & np.isfinite(lo))
    top = hi[good]
    bottom = lo[good]
    peaks = np.maximum.accumulate(np.r_[d.cash.iloc[0], top])[:-1]
    j = np.argmin(bottom / peaks)
    dd = min(0.0, float(bottom[j] / peaks[j] - 1))
    h = np.flatnonzero(top[:j] == peaks[j])
    high = good[h[-1]] if len(h) else 0
    low = good[j]
    back = good[(good > low) & (d[col].to_numpy()[good] >= peaks[j])]
    return {
        "n": len(good),
        "missing": int(use.sum() - len(good)),
        "drawdown": dd,
        "peak": snap(d, high),
        "trough": snap(d, low),
        "peakValue": float(peaks[j]),
        "troughValue": float(bottom[j]),
        "recovered": stamp(ix[back[0]]) if len(back) else None,
    }


def one(df):
    initial = df.cash.iloc[0]
    low = df.mark.idxmin()
    full = df[df.stage == "hedged"]
    spread = full.spot / full.reference - 1
    return {
        "start": stamp(df.index[0]),
        "finish": stamp(df.index[-1]),
        "initial": initial,
        "profit": df.cash.iloc[-1] - initial,
        "dip": df.mark.min() / initial - 1,
        "dipTime": stamp(low),
        "dipPhase": df.loc[low, "stage"],
        "saleDip": df.sale.min() / initial - 1,
        "maxNet": df.delta.abs().max() / initial,
        "maxHeldNet": full.delta.abs().max() / initial,
        "maxSpread": float(spread.abs().max()),
        "spreadTime": stamp(spread.abs().idxmax()),
        "unhedged": int(df.stage.isin(["buying", "selling"]).sum()),
        "missing": int(df.mark.isna().sum()),
    }


def summary(d, trades):
    return {
        "n": len(trades),
        "profit": d.cash.iloc[-1] - d.cash.iloc[0],
        "positive": sum(t["profit"] > 0 for t in trades),
        "rebound": sum(t["profit"] > 0 and t["dip"] < -0.005 for t in trades),
        "unhedged": sum(t["unhedged"] for t in trades),
        "maxNet": max(t["maxNet"] for t in trades),
        "maxHeldNet": max(t["maxHeldNet"] for t in trades),
        "maxSpread": max(t["maxSpread"] for t in trades),
        "worst": min(t["dip"] for t in trades),
        "draws": {k: draw(d, k) for k in LABELS},
    }


def scenario(c, rows, mkt, pay):
    frames = []
    trades = []
    nav = 10000.0
    for i, r in enumerate(rows):
        d = book(c, r, mkt, pay, nav)
        d["order"] = i
        frames.append(d)
        trades.append(one(d))
        nav += r["pnl"]
        assert abs(d.cash.iloc[-1] - nav) < 1e-6
    d = pd.concat(frames, copy=False)
    assert d.index.is_unique and d.index.is_monotonic_increasing
    late = d[d.index >= "2023"]
    assert late.iloc[0].stage == "flat"
    return {
        "trades": trades,
        "all": summary(d, trades),
        "late": summary(late, [t for t in trades if t["start"] >= "2023"]),
    }


def run():
    modes = paths()
    pay = funding()
    result = {}
    for c in ("BTC", "ETH"):
        mkt = prices(c)
        result[c] = {}
        for k, group in modes.items():
            z = scenario(c, group[c], mkt, pay)
            result[c][k] = z
            print(
                c,
                k,
                {
                    mode: round(r["drawdown"] * 100, 4)
                    for mode, r in z["all"]["draws"].items()
                },
                flush=True,
            )
    (HERE / "results.json").write_text(
        json.dumps(result, indent=2, allow_nan=False, default=float) + "\n"
    )


if __name__ == "__main__":
    run()
