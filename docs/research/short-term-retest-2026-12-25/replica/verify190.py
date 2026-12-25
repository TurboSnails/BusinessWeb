"""L-190 independent 2022/600 replay. Run with research-py/.venv/bin/python -B."""
from hashlib import sha256
import json
from pathlib import Path
import sys

import numpy as np
import pandas as pd

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[3]
EPS = 1e-10
RULES = ("HQ", "HN", "RQ", "RN")


def classify(stock):
    """One stock reindexed to all market sessions. No filling or dropping gaps."""
    op, close, adj, vol, amt, lo, hi = stock[
        ["open", "close", "close_adj", "volume", "amount", "low", "high"]
    ].to_numpy(dtype=float, na_value=np.nan).T
    live = (~stock.is_suspended.to_numpy(dtype=bool, na_value=True)
            & (op > 0) & (close > 0) & (adj > 0) & (vol > 0))
    for t in np.flatnonzero(stock.index.year == 2022):
        i = t - 3
        if i < 20 or not live[i:t+1].all() or not adj[i-1] > 0:
            continue
        if close[i] / op[i] <= 1 + EPS or adj[i] / adj[i-1] < 1.03 - EPS:
            continue
        prior = vol[i-20:i][live[i-20:i]]
        if len(prior) < 15 or vol[i] < 1.5 * np.median(prior):
            continue
        raw_w = amt[i] / vol[i]
        if not (0 < raw_w and lo[i] - .01 <= raw_w <= hi[i] + .01):
            continue
        w = raw_w * (adj[i] / close[i])
        if adj[i] / w <= 1 + EPS or adj[t] / adj[i] >= 1 - EPS:
            continue
        after = slice(i+1, t+1)
        lows = lo[after]
        if not ((lows > 0) & (lows <= np.minimum(op[after], close[after]))).all():
            continue
        if (lows * (adj[after] / close[after])).min() / w > 1.01 + EPS:
            continue
        if adj[t] / w < 1 - EPS:
            continue
        held = min(adj[i+1], adj[i+2]) / w >= 1 - EPS
        quiet = vol[after].sum() * 5 <= 9 * vol[i] and vol[t] < vol[t-1]
        yield stock.index[t], ("H" if held else "R") + ("Q" if quiet else "N")


def identify(raw):
    days = pd.DatetimeIndex(raw.date.unique()).sort_values()
    events = {rule: [] for rule in RULES}
    for code, stock in raw[raw.code.str.startswith("600")].groupby("code"):
        for date, rule in classify(stock.set_index("date").reindex(days)):
            events[rule].append((date, code))
    return days, events


def summarize(m, events):
    results = {}
    for rule, pairs in events.items():
        dates, codes = zip(*sorted(pairs))
        t, j = m.days.get_indexer(dates), m.codes.get_indexer(codes)
        assert (t >= 0).all() and (j >= 0).all()
        keep = m.pool[t, j]
        t, j = t[keep], j[keep]
        gross, net, _, status = m.legs(t, j, t+6)
        assert len(t) and not (status == 3).any()
        rows = "".join(f"{m.days[d]:%Y-%m-%d},{m.codes[c]}\n" for d, c in zip(t, j))
        results[rule] = dict(n=len(t), sha256=sha256(rows.encode("utf-8")).hexdigest(),
                             gross=float(gross.mean()), net=float(net.mean()))
    return results


def main():
    sys.path.insert(0, str(ROOT / "research-py"))
    from factorlab import store
    start, end = pd.Timestamp("2021-11-01"), pd.Timestamp("2023-01-01")
    assert end <= store.lockbox_start("cn")
    days, events = identify(pd.read_parquet(
        store.root() / "cn" / "prices.parquet",
        columns=["date", "code", "open", "close", "close_adj", "volume", "amount",
                 "low", "high", "is_suspended"],
        filters=[("date", ">=", start), ("date", "<", end)]))
    assert days.searchsorted("2022-01-01") >= 23
    sys.path.insert(0, str(HERE.parents[1] / "short-term-events-2026-12-25"))
    from scan import Market, CUT
    assert CUT <= pd.Timestamp("2023-11-01")
    m = Market()
    assert days.equals(m.days[(m.days >= start) & (m.days < end)])
    result = summarize(m, events)
    print(json.dumps(result, indent=2, allow_nan=False))
    (HERE / "replica.json").write_text(json.dumps(result, indent=2, allow_nan=False) + "\n",
                                      encoding="utf-8")


if __name__ == "__main__":
    main()
