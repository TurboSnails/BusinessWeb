"""Reconstruct the target executions directly from daily bars, independently of Engine.legs."""

import json
import math

import numpy as np
import pandas as pd

from study309 import HERE, base, lib


def slip(s):
    if s.count() < 10:
        return 0.004
    v = s.median()
    return 0.0005 if v >= 1e9 else 0.001 if v >= 2e8 else 0.002 if v >= 5e7 else 0.004


def audit():
    assert lib.CUT <= pd.Timestamp("2023-11-01")
    e = pd.read_csv(HERE / "events.csv.gz", dtype={"code": str})
    filters = [("date", ">=", pd.Timestamp("2008-01-01")), ("date", "<", lib.CUT)]
    path = base.store.market_dir("cn") / "prices.parquet"
    dates = pd.DatetimeIndex(
        pd.read_parquet(path, columns=["date"], filters=filters).date.unique()
    ).sort_values()
    df = pd.read_parquet(
        path,
        filters=[*filters, ("code", "in", list(e.code.unique()))],
        columns=[
            "code",
            "date",
            "open_adj",
            "close_adj",
            "amount",
            "open",
            "ref_close",
            "is_st",
            "is_suspended",
            "volume",
        ],
    )
    out = []
    for code, g in df.groupby("code"):
        b = g.set_index("date").reindex(dates)
        live = (
            (b.volume > 0)
            & b.is_suspended.eq(False).fillna(False)
            & (b.open_adj > 0)
            & (b.close_adj > 0)
        )
        main = np.where(b.is_st.eq(True).fillna(False), 0.05, 0.10)
        if code.startswith(("300", "301")):
            main[dates >= "2020-08-24"] = 0.2
        if code.startswith(("688", "689")):
            main[:] = 0.2
        ok = live & (
            b.open
            > np.round(np.floor(b.ref_close * (1 - main) * 100 + 0.500001) / 100, 2)
            + 0.0049
        )
        for r in e[e.code == code].itertuples():
            t = dates.get_loc(r.day)
            i = t + 1
            p = np.flatnonzero(live.iloc[:t])[-1]
            assert dates[p] == pd.Timestamp(r.prior) and dates[i] == pd.Timestamp(r.buy)
            assert abs(b.close_adj.iloc[t] / b.close_adj.iloc[p] - 1 - r.ret) < 1e-12
            hit = (
                live.iloc[i]
                and b.open.iloc[i]
                < math.floor(b.ref_close.iloc[i] * (1 + main[i]) * 100 + 0.500001) / 100
                - 0.0049
            )
            gross = net = 0.0
            if hit:
                j = i + 10 + np.flatnonzero(ok.iloc[i + 10 : i + 31])[0]
                gross = b.open_adj.iloc[j] / b.open_adj.iloc[i] - 1
                tax = 0.0005 if dates[j] >= pd.Timestamp("2023-08-28") else 0.001
                net = (1 + gross) * (
                    1 - 0.00026 - tax - slip(b.amount.iloc[j - 20 : j])
                ) / (1 + 0.00026 + slip(b.amount.iloc[i - 20 : i])) - 1
            assert (
                r.status == int(not hit)
                and abs(r.gross - gross) < 1e-12
                and abs(r.net - net) < 1e-12
            )
            if not b.is_st.eq(True).fillna(False).iloc[p]:
                print(r.code, r.day, r.prior, r.kind, r.path, r.net)
            out.append(
                (
                    hit,
                    b.is_st.eq(True).fillna(False).iloc[p],
                    live.iloc[i],
                    j > i + 10 if hit else False,
                )
            )
    assert len(out) == len(e)
    d = pd.DataFrame(out, columns=["fill", "priorST", "live", "delayed"])
    stats = {
        "events": len(e),
        "fills": int(d.fill.sum()),
        "priorST": int(d.priorST.sum()),
        "noTrade": int((~d.live).sum()),
        "delayed": int(d.delayed.sum()),
    }
    print(stats)
    (HERE / "audit.json").write_text(json.dumps(stats, indent=2) + "\n")


if __name__ == "__main__":
    audit()
