"""Reprice the normal stock orders from daily bars, including unresolved positions."""

import json
import math

import numpy as np
import pandas as pd
from study346 import HERE, base, lib


def cost(v, hist, sale):
    x = hist.median() if hist.count() >= 10 else 0
    rate = 0.0005 if x >= 1e9 else 0.001 if x >= 2e8 else 0.002 if x >= 5e7 else 0.004
    return v * (rate + 0.00001 + (0.001 if sale else 0)) + max(5.0, 0.00025 * v)


def check():
    assert lib.CUT <= pd.Timestamp("2023-11-01")
    path = base.store.market_dir("cn") / "prices.parquet"
    cond = [("date", ">=", pd.Timestamp("2012-10-01")), ("date", "<", lib.CUT)]
    cal = pd.DatetimeIndex(
        pd.read_parquet(path, columns=["date"], filters=cond).date.unique()
    ).sort_values()
    z = pd.read_csv(HERE / "orders.csv.gz", dtype={"code": str})
    z = z[(z["mode"] == "normal") & (z["rank"] == 0)]
    cols = [
        "code",
        "date",
        "open",
        "open_adj",
        "close_adj",
        "amount",
        "is_st",
        "is_suspended",
        "ref_close",
        "volume",
    ]
    raw = pd.read_parquet(
        path, columns=cols, filters=[*cond, ("code", "in", list(z.code.unique()))]
    )
    grouped = z.groupby("code")
    pending = []
    rebuilt = []
    for code, group in raw.groupby("code"):
        d = group.set_index("date").reindex(cal)
        live = (
            (d.volume > 0)
            & d.is_suspended.eq(False).fillna(False)
            & (d.open_adj > 0)
            & (d.close_adj > 0)
        )
        ratio = np.where(d.is_st.eq(True).fillna(False), 0.05, 0.10)
        if code.startswith(("300", "301")):
            ratio[cal >= "2020-08-24"] = 0.2
        if code.startswith(("688", "689")):
            ratio[:] = 0.2
        buy = live & (
            d.open < np.floor(d.ref_close * (1 + ratio) * 100 + 0.500001) / 100 - 0.0049
        )
        sell = live & (
            d.open > np.floor(d.ref_close * (1 - ratio) * 100 + 0.500001) / 100 + 0.0049
        )
        for r in grouped.get_group(code).itertuples():
            entry = cal.searchsorted(str(r.year))
            t = cal.get_loc(r.day)
            i = t + 1
            assert cal[i] == pd.Timestamp(r.sDate) and buy.iloc[entry] and entry < t
            held = r.q * d.open.iloc[entry] / d.open_adj.iloc[entry]
            assert abs(held * d.close_adj.iloc[t] - r.baseValue) < 1e-5
            if not sell.iloc[i]:
                assert r.increment == r.sold == 0
                rebuilt.append(0.0)
                continue
            q = int(held * d.open_adj.iloc[i] / d.open.iloc[i] / 100 + 1e-7) * 100
            assert r.sold == q
            v = q * d.open.iloc[i]
            sales = v - cost(v, d.amount.iloc[i - 20 : i], True)
            assert abs(sales - r.sale) < 1e-5
            j = np.flatnonzero(buy.iloc[i + 10 :])[0] + i + 10
            assert cal[j] < pd.Timestamp("2023-08-28")
            need = v * d.open_adj.iloc[j] / d.open_adj.iloc[i]
            lots = math.ceil(need / d.open.iloc[j] / 100 - 1e-7) * 100
            if code.startswith(("688", "689")):
                lots = max(lots, 200)
            result = (
                sales
                - need
                - cost(lots * d.open.iloc[j], d.amount.iloc[j - 20 : j], False)
            )
            assert (j > i + 30) == r.unrestored
            if r.unrestored:
                marked = (
                    sales
                    - v
                    * d.close_adj.iloc[: i + 31].dropna().iloc[-1]
                    / d.open_adj.iloc[i]
                )
                pending.append(
                    {
                        "code": code,
                        "planned": r.bDate,
                        "markDate": r.rebuyDate,
                        "actual": str(cal[j].date()),
                        "wait": int(j - i - 10),
                        "mark": marked,
                        "ifRestored": result,
                    }
                )
                assert abs(marked - r.increment) < 1e-5
            else:
                assert (
                    r.bought == lots
                    and cal[j] == pd.Timestamp(r.rebuyDate)
                    and abs(result - r.increment) < 1e-5
                )
            rebuilt.append(result)
    assert len(rebuilt) == len(z)
    residual = (
        sum(rebuilt)
        - sum(x["ifRestored"] - x["mark"] for x in pending)
        - z.increment.sum()
    )
    assert abs(residual) < 1e-5
    out = {"count": len(z), "residual": residual, "open": pending}
    print(out)
    (HERE / "audit.json").write_text(json.dumps(out, indent=2) + "\n")


if __name__ == "__main__":
    check()
