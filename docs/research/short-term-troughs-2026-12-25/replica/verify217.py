"""Independent L-217 check for 600xxx stocks on 2022 signal dates (804a69cb9)."""
import hashlib
import json
from pathlib import Path
import sys

import numpy as np
import pandas as pd

HERE = Path(__file__).resolve().parent
EPS = 1e-10
GROUPS = ("2Q", "2N", "3Q", "3N")


def classify(close, volume):
    """One eligible stock, 36 observations ending on T. Invalid prints have NaN volume."""
    if not (np.isfinite(close).all() and close.min() > 0 and
            np.isfinite(volume).all() and volume.min() > 0):
        return None
    c = 34
    if close[c] > min(close[30:35]) or close[35] / close[c] <= 1 + EPS:
        return None
    peak = max(close[:20])

    def trough(start):
        # Negative index breaks ties toward the later session.
        return min(range(start, start + 5), key=lambda i: (close[i], -i))

    def rebound(i, j):
        return (j - i >= 3 and
                max(close[i+1:j]) / max(close[i], close[j]) >= 1.02 - EPS)

    b = trough(25)
    pair = [close[b], close[c]]
    if (max(pair) / peak > .92 + EPS or max(pair) / min(pair) > 1.03 + EPS
            or not rebound(b, c)):
        return None
    a = trough(20)
    triple = [close[a], *pair]
    lows = [b, c]
    if (close[a] / peak <= .92 + EPS and max(triple) / min(triple) <= 1.03 + EPS
            and rebound(a, b)):
        lows.insert(0, a)
    totals = [volume[i-1] + volume[i] for i in lows]
    quiet = all(x > y for x, y in zip(totals, totals[1:]))
    return str(len(lows)) + ("Q" if quiet else "N")


def raw_volume(path, days, codes):
    data = pd.read_parquet(
        path, columns=["date", "code", "open", "close", "volume", "is_suspended"],
        filters=[("date", "<", pd.Timestamp("2023-11-01")),
                 ("date", ">=", days[0]), ("date", "<=", days[-1]),
                 ("code", "in", list(codes))],
    )
    live = ((data.open > 0) & (data.close > 0) & (data.volume > 0)
            & ~data.is_suspended.fillna(True).astype(bool))
    wide = data.loc[live].pivot(index="date", columns="code", values="volume")
    return wide.reindex(index=days, columns=codes).to_numpy(dtype=float, na_value=np.nan)


def signals(m, path):
    dates = np.flatnonzero(m.days.year == 2022)
    stocks = np.flatnonzero(m.codes.str.fullmatch("600[0-9]{3}"))
    start = dates[0] - 35
    days = m.days[start:dates[-1]+1]
    volume = raw_volume(path, days, m.codes[stocks])
    groups = {g: [] for g in GROUPS}
    for t in dates:
        for k in np.flatnonzero(m.pool[t, stocks]):
            j = stocks[k]
            group = classify(m.c[t-35:t+1, j], volume[t-start-35:t-start+1, k])
            if group:
                groups[group].append((t, j))
    return groups


def summarize(m, rows):
    t, j = np.asarray(sorted(rows), dtype=int).T  # Market axes are sorted.
    gross, net, _, status = m.legs(t, j, t + 6)
    if (status == 3).any() or not np.isfinite([gross, net]).all():
        raise ValueError("Incomplete L-159 returns")
    lines = "".join(f"{m.days[d]:%Y-%m-%d},{m.codes[s]}\n" for d, s in zip(t, j))
    return dict(n=len(rows), sha256=hashlib.sha256(lines.encode("utf-8")).hexdigest(),
                gross=float(gross.mean()), net=float(net.mean()))


def main():
    sys.path.insert(0, str(HERE.parents[1] / "short-term-events-2026-12-25"))
    from scan import Market, store, CUT
    if CUT > pd.Timestamp("2023-11-01"):
        raise ValueError("L-162 cutoff exceeds lockbox boundary")
    market = Market()
    groups = signals(market, store.market_dir("cn") / "prices.parquet")
    result = {g: summarize(market, rows) for g, rows in groups.items()}
    print(f"{(market.days.year == 2022).sum()} sessions, {market.days[-1]:%Y-%m-%d} last read")
    out = json.dumps(result, indent=2, allow_nan=False) + "\n"
    (HERE / "check.json").write_text(out, encoding="utf-8")
    print(out)


if __name__ == "__main__":
    main()
