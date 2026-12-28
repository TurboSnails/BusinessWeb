"""Recheck event inclusion and nearest matches from historical bars without Market.pool or nearest()."""

import json

import numpy as np
import pandas as pd
from explain342 import read
from study342 import HERE, base, lib


def replay():
    z = read("selection")
    e = read("events")
    assert lib.CUT <= pd.Timestamp("2023-11-01")
    data = pd.read_parquet(
        base.store.market_dir("cn") / "prices.parquet",
        filters=[("date", ">=", pd.Timestamp("2008-01-01")), ("date", "<", lib.CUT)],
        columns=[
            "date",
            "code",
            "amount",
            "open",
            "open_adj",
            "volume",
            "close",
            "close_adj",
            "is_st",
            "is_suspended",
            "industry",
            "mcap_float",
        ],
    )
    dates = pd.Index(sorted(data.date.unique()))
    assert dates[-1] < lib.CUT
    codes = pd.Index(sorted(data.code.unique()))
    i, j = dates.get_indexer(data.date), codes.get_indexer(data.code)

    def scatter(s, default=np.nan):
        arr = np.full((len(dates), len(codes)), default)
        arr[i, j] = s
        return arr

    live = (data.volume > 0) & ~data.is_suspended.fillna(True)
    eligible = scatter(
        live & ~data.is_st.fillna(False) & (data.open_adj > 0) & (data.close_adj > 0),
        False,
    )
    tape = scatter(live & (data.close > 0) & (data.open > 0), False)
    industry = scatter(data.industry.notna(), False)
    close = scatter(data.close_adj)
    cap = scatter(data.mcap_float)
    amount = pd.DataFrame(scatter(data.amount))
    del data
    adv = amount.shift(1).rolling(20, min_periods=10).median().to_numpy()
    del amount
    eligible &= (adv >= 3e6) & (cap > 0) & ((close > 0).cumsum(axis=0) >= 120)
    listed = {}
    paired = 0
    checks = e.dropna(subset=base.REFS).groupby("day")
    checked = 0
    boards = np.array([code[:2] for code in codes])
    for day, notices in z.groupby("day"):
        t = dates.get_loc(pd.Timestamp(day))
        mask = eligible[t].copy()
        if mask.sum() > 50:
            mask &= cap[t] >= np.percentile(cap[t, mask], 30)
        mask &= industry[t] & tape[t - 4 : t + 1].all(axis=0) & (close[t - 20] > 0)
        with np.errstate(divide="ignore", invalid="ignore"):
            pre = close[t - 1] / close[t - 4] - 1
            now = close[t] / close[t - 1] - 1
        for r in notices.itertuples():
            a = codes.get_loc(r.code)
            if mask[a] and abs(pre[a]) >= 0.1 - 1e-10:
                listed[r.id] = "U" if pre[a] > 0 else "D"
            mask[a] = False
        if day not in checks.groups:
            continue
        for r in checks.get_group(day).itertuples():
            p = codes.get_loc(r.code)
            f = abs(pre - pre[p])
            h = abs(now - now[p])
            ids = np.flatnonzero(
                mask
                & (boards == r.code[:2])
                & (f <= 0.03 + 1e-10)
                & (h <= 0.02 + 1e-10)
            )
            checked += 1
            if not len(ids):
                assert pd.isna(r.peer_code)
                continue
            chosen = min(ids, key=lambda a: (4 * f[a] ** 2 + 9 * h[a] ** 2, codes[a]))
            assert codes[chosen] == r.peer_code, (r.id, r.peer_code, codes[chosen])
            paired += 1
    assert listed == e.set_index("id").kind.to_dict()
    out = {
        "announcements": len(z),
        "signals": len(listed),
        "tested": checked,
        "paired": paired,
    }
    print(out)
    (HERE / "replica.json").write_text(json.dumps(out, indent=2) + "\n")


if __name__ == "__main__":
    replay()
