"""Descriptive overlap, cash reconciliation, drawdown and event attribution."""

import json

import numpy as np
import pandas as pd

from book210 import CAPITAL, CASES, DAYS, HERE, age, replay, tapes, verify

MONTHS = sorted({day[:7] for day in DAYS})


def delta(x):
    return x.diff().fillna(x.iloc[0]).where(lambda s: s.abs() > 1e-7, 0.0)


def overlap(d):
    moves = delta(d[["M", "R"]])
    both = moves[d.active_M.eq(1) & d.active_R.eq(1)]
    month = moves.groupby(moves.index.str[:7]).sum()
    return {
        "corr": moves.M.corr(moves.R),
        "monthly": month.M.corr(month.R),
        "joint_corr": both.M.corr(both.R),
        "m_days": int(d.active_M.sum()),
        "r_days": int(d.active_R.sum()),
        "joint": len(both),
        "both_loss": int(((both.M < 0) & (both.R < 0)).sum()),
        "opposite": int((both.M * both.R < 0).sum()),
        "joint_loss": float(both[(both.M < 0) & (both.R < 0)].to_numpy().sum()),
    }


def interval(x):
    n = len(x)
    starts = np.random.default_rng(210).integers(0, n, (10000, (n + 2) // 3))
    idx = ((starts[:, :, None] + np.arange(3)) % n).reshape(10000, -1)[:, :n]
    return np.quantile(x.to_numpy()[idx].mean(axis=1), [0.025, 0.975]).tolist()


def risk(d):
    equity = d.equity
    high = equity.cummax().clip(lower=CAPITAL)
    draw = equity / high - 1
    low = draw.idxmin()
    peaks = equity.loc[:low].loc[lambda x: x >= high[low]]
    start = peaks.index[-1] if len(peaks) else None
    recover = equity.loc[low:].loc[lambda x: x >= high[low]]
    return {
        "dd": draw.min(),
        "peak": start,
        "trough": low,
        "recovery": recover.index[0] if len(recover) else None,
        "loss": equity[low] - high[low],
        "contribution": {
            leg: d.at[low, leg] - (d.at[start, leg] if start else 0.0) for leg in "MR"
        },
    }


def numbers(t, d):
    f = t[t.pnl.notna()]
    top = f.groupby("entry").pnl.sum().sort_values(ascending=False)
    bycode = f.groupby("code").pnl.sum().nlargest(10)
    x = (f.pnl - f.etf).groupby(f.entry.str[:7]).sum().reindex(MONTHS, fill_value=0.0)
    years = age(DAYS[0], DAYS[-1]) / 365.25
    pnl = f.pnl.sum()
    return {
        "n": len(f),
        "signals": len(t),
        "dates": len(top),
        "status": {k: int(v) for k, v in t.status.value_counts().items()},
        "profit": pnl,
        "after": pnl - f.carry.sum(),
        "annual": (1 + pnl / CAPITAL) ** (1 / years) - 1,
        "weight": (1 - d.cash / d.equity).mean(),
        "max_weight": (1 - d.cash / d.equity).max(),
        "win": (f.pnl > 0).mean(),
        "median": f.pnl.median(),
        "etf": f.etf.sum(),
        "diff": x.sum(),
        "monthly": x.mean(),
        "ci": interval(x),
        "risk": risk(d),
        "annual_pnl": delta(d.equity - CAPITAL)
        .groupby(d.index.str[:4])
        .sum()
        .to_dict(),
        "net_leg": f.groupby("leg").pnl.sum().to_dict(),
        "remove10": pnl - top.head(10).sum(),
        "remove20": pnl - top.head(20).sum(),
        "remove10code": pnl - bycode.sum(),
        "top20": top.head(20).to_dict(),
        "worst10": top.tail(10).to_dict(),
    }


def reconcile(standalone, pool):
    assert standalone.index.is_unique and sorted(standalone.index) == sorted(pool.index)
    assert (standalone.entry == pool.loc[standalone.index].entry).all()
    f = standalone.pnl.notna()
    g = pool.pnl.notna().reindex(f.index)
    same = standalone.index[f & g]
    np.testing.assert_allclose(
        standalone.loc[same, "pnl"], pool.loc[same, "pnl"], atol=1e-8, rtol=0
    )
    out = {}
    for label, mask, side, skipped in [
        ("lost", f & ~g, standalone, pool),
        ("added", ~f & g, pool, standalone),
    ]:
        ids = mask.index[mask]
        sel = side.loc[ids]
        out[label] = {
            "n": len(sel),
            "value": sel.pnl.sum(),
            "days": int(sel.entry.nunique()),
            "by_leg": sel.groupby("leg").pnl.sum().to_dict(),
            "reasons": skipped.loc[ids, "status"].value_counts().to_dict(),
        }
    out["change"] = pool.pnl.sum() - standalone.pnl.sum()
    assert abs(out["change"] - out["added"]["value"] + out["lost"]["value"]) < 1e-6
    return out


def run():
    tape = tapes()
    verify(tape)
    results = {}
    history = {}
    tickets = {}
    for case in CASES:
        books = {leg: replay(tape, leg, case) for leg in ["M", "R", "MR"]}
        row = {leg: numbers(*book) for leg, book in books.items()}
        s = pd.concat([books[b][0] for b in "MR"])
        d = pd.concat([books[b][1][[b, "active_" + b]] for b in "MR"], axis=1)
        row.update(
            separate=overlap(d),
            pooled=overlap(books["MR"][1]),
            changes=reconcile(s, books["MR"][0]),
        )
        results[case] = row
        for leg, (t, nav) in books.items():
            history[case, leg] = nav
            tickets[case, leg] = t
        print(
            case,
            *[
                f"{row[b]['annual']:.2%}/{row[b]['risk']['dd']:.2%}"
                for b in ["M", "R", "MR"]
            ],
            row["changes"]["change"],
        )
    for k, frames in [("daily", history), ("orders", tickets)]:
        pd.concat(frames, names=["scenario", "book"]).to_csv(
            HERE / (k + ".csv.gz"),
            float_format="%.9f",
            compression={"method": "gzip", "mtime": 0},
        )
    (HERE / "results.json").write_text(
        json.dumps(results, ensure_ascii=False, indent=2, allow_nan=False) + "\n"
    )


if __name__ == "__main__":
    run()
