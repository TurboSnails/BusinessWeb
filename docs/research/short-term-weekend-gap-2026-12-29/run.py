"""BTC/USD fixed-clock weekend rebound. Only aggregates may leave the local output directory."""

import json
import sys
from datetime import timedelta
from decimal import Decimal
from pathlib import Path

import numpy as np
import pandas as pd


def load(folder):
    bars = pd.read_csv(
        folder / "XBTUSD_5.csv",
        names=["t", "op", "hi", "lo", "close", "vol", "count"],
        float_precision="round_trip",
    )
    bars = bars.loc[(bars.t >= 1514764800) & (bars.t < 1767225600)].set_index("t")
    assert bars.index.is_monotonic_increasing and bars.index.is_unique
    assert (bars.index % 300 == 0).all() and not bars.isna().any().any()
    assert (bars[["lo", "op", "hi", "close", "vol", "count"]] > 0).all().all()
    assert (
        (bars.hi >= bars[["op", "close"]].max(axis=1))
        & (bars.lo <= bars[["op", "close"]].min(axis=1))
    ).all()
    return bars


def seconds(day, h, m):
    return int(
        (pd.Timestamp(day) + pd.Timedelta(hours=h, minutes=m))
        .tz_localize("America/Chicago")
        .timestamp()
    )


def fill(bars, day, ref, minute, scale):
    start = seconds(day, 17, minute)
    end = seconds(day + timedelta(days=1), 17, minute)
    result = {
        "entry_date": day.isoformat(),
        "exit_date": (day + timedelta(days=1)).isoformat(),
        "asset": "XBTUSD",
        "net_ret": 0.0,
        "missing": "entry",
    }
    if start not in bars.index:
        return result
    exits = bars.loc[end : end + 3600]
    buy = bars.at[start, "op"]
    paid = buy * (1 + 0.004 * scale) * (1 + 0.0005 * scale)
    if exits.empty:
        result.update(net_ret=-1.0, missing="exit")
        return result
    actual = int(exits.index[0])
    sell = bars.at[actual, "op"]
    inside = bars.loc[start : actual - 1]
    proceeds = (1 - 0.004 * scale) * (1 - 0.0005 * scale)
    hit = bool(inside.hi.max() >= ref)
    result.update(
        net_ret=sell * proceeds / paid - 1,
        missing="",
        hit=hit,
        already=bool(buy >= ref),
        gross=sell / buy - 1,
        worst=inside.lo.min() * proceeds / paid - 1,
        thin=bool(
            1000 / paid > 0.01 * min(bars.at[start, "vol"], bars.at[actual, "vol"])
        ),
    )
    return result


def simulate(bars, shift=0):
    rows = [[], [], []]
    seen = 0
    days = pd.date_range("2018-01-01", "2025-12-31", freq="W-SUN")
    for anchor in days:
        d = anchor.date() - timedelta(days=shift)
        left = seconds(d - timedelta(days=2), 15, 55)
        right = seconds(d, 16, 55)
        if left not in bars.index or right not in bars.index:
            continue
        seen += 1
        f = bars.at[left, "close"]
        if Decimal(str(bars.at[right, "close"])) >= Decimal(str(f)) * Decimal("0.98"):
            continue
        for bucket, (minute, mult) in zip(rows, [(5, 1), (5, 2), (10, 1)], strict=True):
            bucket.append(fill(bars, d, f, minute, mult))
    return [pd.DataFrame(r) for r in rows], {"total": len(days), "available": seen}


def summarize(d):
    live = d[d.missing == ""]
    hits = live[live.hit.astype(bool)] if len(live) else live

    def avg(x):
        return float(x.mean()) if len(x) else None

    equity = np.r_[1.0, (1 + d.net_ret).cumprod()]
    return {
        "n": len(d),
        "traded": len(live),
        "missBuy": int((d.missing == "entry").sum()),
        "missSell": int((d.missing == "exit").sum()),
        "mean": avg(d.net_ret),
        "gross": avg(live.gross) if len(live) else None,
        "hit": len(hits),
        "recoveredLoss": int((hits.net_ret < 0).sum()),
        "recoveredWin": int((hits.net_ret > 0).sum()),
        "already": int(live.already.sum()) if len(live) else 0,
        "thin": int(live.thin.sum()) if len(live) else 0,
        "worstLow": float(live.worst.min()) if len(live) else None,
        "dd": float((equity / np.maximum.accumulate(equity) - 1).min()),
        "ending": 1000 * float(equity[-1]),
        "wins": int((d.net_ret > 0).sum()),
    }


def main(inputs, out):
    bars = load(inputs)
    result = {}
    for name, shift in [("sun", 0), ("wed", 4)]:
        tables, calendar = simulate(bars, shift)
        result[name] = {"calendar": calendar}
        for label, table in zip(["main", "cost2x", "late"], tables, strict=True):
            if not shift:
                suffix = "" if label == "main" else "-" + label
                table[["entry_date", "exit_date", "asset", "net_ret"]].to_csv(
                    out / f"trades{suffix}.csv", index=False
                )
            result[name][label] = {}
            for key, sub in [
                ("full", table),
                ("early", table[table.entry_date < "2022"]),
                ("late", table[table.entry_date >= "2022"]),
            ]:
                result[name][label][key] = summarize(sub)
    (out / "overview.json").write_text(
        json.dumps(result, indent=2, allow_nan=False) + "\n"
    )


if __name__ == "__main__":
    main(Path(sys.argv[1]), Path(sys.argv[2]))
