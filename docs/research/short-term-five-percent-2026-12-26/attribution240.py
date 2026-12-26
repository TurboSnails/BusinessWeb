"""Post-result diagnostics. Independent bar classification and scalar trade replay."""

import json
from collections import Counter

import numpy as np
import pandas as pd

from run240 import HERE, RULES, lib, save


def read(name):
    return pd.read_csv(
        HERE / (name + ".csv.gz"),
        dtype={"id": str, "code": str},
        float_precision="round_trip",
    )


def p2(seq):
    assert len(seq) == 11
    v = [b[3] for b in seq]
    u = [i for i in range(1, 11) if seq[i][2] > seq[i][1]]
    d = [i for i in range(1, 11) if seq[i][2] < seq[i][1]]
    return (
        min(len(u), len(d)) >= 3
        and 3 * sum(v[i] > v[i - 1] for i in u) >= 2 * len(u)
        and 3 * sum(v[i] < v[i - 1] for i in d) >= 2 * len(d)
        and 10 * sum(v[i] for i in u) * len(d) >= 13 * sum(v[i] for i in d) * len(u)
    )


def subtract(seq, qty):
    assert 0 < qty < seq[-1][3]
    a = seq[:-1] + [[*seq[-1][:3], seq[-1][3] - qty]]
    return {
        "still_up": a[-1][2] > a[-1][1] and a[-1][3] > a[-2][3],
        "still_p2": p2(a),
        "still_higher": a[-1][3] > a[-2][3],
    }


def bars(m, x, raw):
    evidence = []
    for r in x[x.day_qty.notna()].itertuples():
        day = pd.Timestamp(r.actual)
        i = m.days.get_loc(day)
        a = raw.loc[r.code].reindex(m.days[i - 10 : i + 1])
        assert (
            not a.is_suspended.any()
            and a.volume.min() > 0
            and not a.volume.isna().any()
        )
        b = [
            [d.strftime("%F"), y.open, y.close, round(y.volume)]
            for d, y in a.iterrows()
        ]
        v = b[-1][3]
        assert np.max(np.abs(a.volume - a.volume.round())) < 1e-6
        assert abs(v - r.volume) < 1e-6 and np.isclose(
            v / b[-2][3], r.multiple, rtol=1e-12
        )
        up = b[-1][2] > b[-1][1] and v > b[-2][3]
        assert up == r.up and p2(b) == r.p2
        evidence.append(
            {
                "id": r.id,
                "code": r.code,
                "actual": r.actual,
                "bars": b,
                "qty": int(r.day_qty),
                "part": r.part,
                "up": up,
                "p2": p2(b),
                "higher": v > b[-2][3],
                **subtract(b, r.day_qty),
            }
        )
    save("bars.json", evidence)
    alt = next(a for a in evidence if a["code"] == "300400")
    return subtract(alt["bars"], alt["qty"] - 10000)


def reason(r, m, raw):
    j, t = r.j, r.t
    if j < 0:
        return "no_code"
    a = raw.loc[r.code].reindex(m.days[t - 1 : t + 1])
    live = (
        (~a.is_suspended.fillna(True)) & (a.volume > 0) & (a.open > 0) & (a.close > 0)
    )
    if not live.iloc[1]:
        return "missing_today"
    if not live.iloc[0]:
        return "missing_yesterday"
    if a.is_st.iloc[-1]:
        return "ST"
    if not m.adv[t, j] >= 3e6:
        return "turnover"
    if not m.cap[t, j] > 0:
        return "float"
    if np.sum(m.c[: t + 1, j] > 0) < 120:
        return "history"
    if not m.c[t - 20, j] > 0:
        return "return20"
    if m.ind[t, j] < 0:
        return "industry"
    if not m.pool[t, j]:
        return "size_or_rank"
    return "eligible"


def trade(m, i, j):
    if not m.buy[i, j]:
        return 0.0, 0.0, 1, None
    for sell in range(i + 10, i + 31):
        if m.next_sell[sell, j] == sell:
            s = 0
            sale = m.o[sell, j]
            credit = sale * (1 - m.rs[sell] - m.slip[sell, j])
            break
    else:
        s = 2
        sale = credit = m.close_ff[sell, j]
    cost = m.o[i, j] * (1 + m.rb[i] + m.slip[i, j])
    return sale / m.o[i, j] - 1, credit / cost - 1, s, m.days[sell].strftime("%F")


def main():
    assert lib.CUT <= pd.Timestamp("2023-11-01")
    a, e, x = map(read, ["selection", "events", "corrected"])
    m = lib.Market()
    raw = (
        pd.read_parquet(
            lib.store.market_dir("cn") / "prices.parquet",
            columns=[
                "date",
                "code",
                "open",
                "close",
                "volume",
                "is_suspended",
                "is_st",
            ],
            filters=[
                ("date", ">=", pd.Timestamp("2014-01-01")),
                ("date", "<", lib.CUT),
                ("code", "in", a.code.unique().tolist()),
            ],
        )
        .set_index(["code", "date"])
        .sort_index()
    )
    other = bars(m, x, raw)
    a["reason"] = [reason(r, m, raw) for r in a.itertuples()]
    assert (a.reason.eq("eligible") == a.eligible).all()
    save("eligibility.csv.gz", a[["id", "code", "day", "B", "reason"]])
    b = e[e.id.isin(a[a.pick_B].id)]
    leg = []
    for r in e.itertuples():
        i = m.days.searchsorted(pd.Timestamp(r.date), side="right")
        assert m.days[i].strftime("%F") == r.buy
        g, n, s, end = trade(m, i, r.j)
        assert (
            np.allclose(
                [g, n, trade(m, i + 1, r.j)[1]],
                [r.gross, r.net, r.late_net],
                rtol=1e-12,
                atol=1e-14,
            )
            and s == r.status
        )
        leg.append(
            {
                "id": r.id,
                "code": r.code,
                "entry": r.buy,
                "exit_or_mark": end,
                "status": s,
            }
        )
    save("trades.csv.gz", pd.DataFrame(leg))
    z = b.groupby("code").net.mean()
    leave = {c: b[b.code != c].groupby("day").net.mean().mean() for c in z.index}
    orders = read("orders")
    tests = json.loads((HERE / "results.json").read_text())["tests"]
    for k in RULES:
        for lag, field in enumerate(("account", "late_account")):
            u = orders[(orders.rule == k) & (orders.delay == lag)]
            assert abs(u.pnl.sum() - tests[k][field]["net_profit"]) < 1e-6
    save(
        "audit.json",
        {
            "eligibility": Counter(a[a.B].reason),
            "leave_stock": leave,
            "equal_stock": z.mean(),
            "alternative": other,
            "verified_legs": len(leg) * 2,
        },
    )


if __name__ == "__main__":
    main()
