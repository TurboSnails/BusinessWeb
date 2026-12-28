"""Recheck event inclusion and all three gross controls from historical bars without Market.pool or nearest()."""

import json
import sys

import numpy as np
import pandas as pd
from study345 import HERE, base, lib


def read(name):
    return pd.read_csv(HERE / (name + ".csv.gz"), dtype={"code": str, "id": str})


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
            "ref_close",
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
    industry = scatter(pd.factorize(data.industry)[0], -1)
    close = scatter(data.close_adj)
    op = scatter(data.open_adj)
    cap = scatter(data.mcap_float)
    cash = scatter(data.amount)
    last_price = pd.DataFrame(np.where(tape, close, np.nan)).ffill().to_numpy()
    # Use the price-limit function for ratios only. Round and apply on raw bars.
    limit = sys.modules["engine"].limit_ratio(
        codes, dates, scatter(data.is_st.fillna(False), False)
    )
    raw = scatter(data.open)
    ref = scatter(data.ref_close)
    buy = tape & (raw < np.floor(ref * (1 + limit) * 100 + 0.500001) / 100 - 0.0049)
    exit_ok = tape & (raw > np.floor(ref * (1 - limit) * 100 + 0.500001) / 100 + 0.0049)
    del data, raw, ref, limit
    adv = pd.DataFrame(cash).shift(1).rolling(20, min_periods=10).median().to_numpy()
    eligible &= (adv >= 3e6) & (cap > 0) & ((close > 0).cumsum(axis=0) >= 120)
    listed = {}
    checks = e.set_index("id")
    replayed = 0
    counts = {key: 0 for key in base.REFS}

    def bucket(mask, values):
        b = np.full(len(mask), -1)
        ok = mask & np.isfinite(values)
        if ok.sum() >= 25:
            b[ok] = values[ok].argsort().argsort() * 5 // ok.sum()
        return b

    for day, notices in z.groupby("day"):
        t = dates.get_loc(pd.Timestamp(day))
        mask = eligible[t].copy()
        if mask.sum() > 50:
            mask &= cap[t] >= np.percentile(cap[t, mask], 30)
        sz = bucket(mask, cap[t])
        mom = bucket(mask, close[t] / close[t - 20] - 1)
        mask &= (
            (industry[t] >= 0)
            & tape[t]
            & (sz >= 0)
            & (mom >= 0)
            & (last_price[t - 1] > 0)
        )
        ids = np.flatnonzero(mask)
        other = ~codes[ids].isin(notices.code)
        r = close[t, ids] / last_price[t - 1, ids] - 1
        a = cash[t, ids] / adv[t, ids]
        rg = pd.Series(r).rank(method="first").to_numpy() - 1
        ag = pd.Series(a).rank(method="first").to_numpy() - 1
        labels = [
            sz[ids] * 5 + mom[ids],
            industry[t, ids],
            (rg * 5 // len(ids)) * 5 + (ag * 5 // len(ids)),
        ]
        active = exit_ok[t + 11 : t + 32, ids]
        out = t + 11 + active.argmax(axis=0)
        mark = np.where(active.any(axis=0), op[out, ids], last_price[t + 31, ids])
        gross = np.where(buy[t + 1, ids], mark / op[t + 1, ids] - 1, 0.0)
        for q in notices.itertuples():
            a = codes.get_loc(q.code)
            if not mask[a]:
                continue
            listed[q.id] = q.kind
            loc = np.flatnonzero(ids == a)[0]
            row = checks.loc[q.id]
            assert abs(gross[loc] - row.gross) < 1e-10
            replayed += 1
            for key, lab in zip(base.REFS, labels, strict=True):
                peer = other & (lab == lab[loc])
                if peer.sum() < 5:
                    assert pd.isna(row[key])
                else:
                    assert abs(row.net - gross[peer].mean() - row[key]) < 1e-10, (
                        q.id,
                        key,
                    )
                    counts[key] += 1
    assert listed == checks.kind.to_dict()
    out = {"announcements": len(z), "replayed": replayed, "controls": counts}
    print(out)
    (HERE / "replica.json").write_text(json.dumps(out, indent=2) + "\n")


if __name__ == "__main__":
    replay()
