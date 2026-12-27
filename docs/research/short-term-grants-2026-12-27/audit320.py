"""Reconstruct the target executions directly from daily bars, independently of Engine.legs."""

import json
import math

import numpy as np
import pandas as pd
from study320 import HERE, base, lib


def slip(s):
    if s.count() < 10:
        return 0.004
    v = s.median()
    return 0.0005 if v >= 1e9 else 0.001 if v >= 2e8 else 0.002 if v >= 5e7 else 0.004


def p2(window):
    if (
        len(window) != 11
        or not (
            window.volume.gt(0)
            & window.open.gt(0)
            & window.close.gt(0)
            & window.is_suspended.eq(False)
        )
        .fillna(False)
        .all()
    ):
        return False
    up, down = [], []
    inc = dec = 0
    for prev, cur in zip(
        window.itertuples(), window.iloc[1:].itertuples(), strict=False
    ):
        if cur.close > cur.open:
            up.append(int(cur.volume))
            inc += int(cur.volume > prev.volume)
        if cur.close < cur.open:
            down.append(int(cur.volume))
            dec += int(cur.volume < prev.volume)
    return (
        min(len(up), len(down)) >= 3
        and inc * 3 >= 2 * len(up)
        and dec * 3 >= 2 * len(down)
        and sum(up) * 10 * len(down) >= sum(down) * 13 * len(up)
    )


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
            "close",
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
            assert p == t - 1 and dates[i] == pd.Timestamp(r.buy)
            assert p2(b.iloc[t - 10 : t + 1]) == r.V
            valid_start = bool(live.iloc[t - 21])
            prev20 = (
                (b.close_adj.iloc[p] / b.close_adj.iloc[t - 21] - 1)
                if valid_start
                else np.nan
            )
            np.testing.assert_allclose(prev20, r.prior20, atol=1e-12)
            assert getattr(r, r.kind + "D") == bool(
                valid_start and prev20 <= -0.10 + 1e-12
            )
            assert getattr(r, r.kind + "V") == r.V
            assert abs(b.close_adj.iloc[t] / b.close_adj.iloc[p] - 1 - r.ret) < 1e-12
            hit = (
                live.iloc[i]
                and b.open.iloc[i]
                < math.floor(b.ref_close.iloc[i] * (1 + main[i]) * 100 + 0.500001) / 100
                - 0.0049
            )
            gross = net = 0.0
            if hit:
                valid = np.flatnonzero(ok.iloc[i + 10 : i + 31])
                j = i + 10 + valid[0] if len(valid) else i + 30
                gross = (
                    b.open_adj.iloc[j]
                    if len(valid)
                    else b.close_adj.iloc[: j + 1].dropna().iloc[-1]
                ) / b.open_adj.iloc[i] - 1
                tax = 0.0005 if dates[j] >= pd.Timestamp("2023-08-28") else 0.001
                net = (1 + gross) * (
                    1 - 0.00026 - tax - slip(b.amount.iloc[j - 20 : j])
                    if len(valid)
                    else 1
                ) / (1 + 0.00026 + slip(b.amount.iloc[i - 20 : i])) - 1
            assert (
                r.status == (1 if not hit else 0 if len(valid) else 2)
                and abs(r.gross - gross) < 1e-12
                and abs(r.net - net) < 1e-12
            )
            out.append(
                (
                    hit,
                    r.V,
                    live.iloc[i],
                    j > i + 10 if hit and len(valid) else False,
                    r.status == 2,
                )
            )
    assert len(out) == len(e)
    d = pd.DataFrame(out, columns=["fill", "V", "live", "delayed", "stuck"])
    stats = {
        "events": len(e),
        "fills": int(d.fill.sum()),
        "P2": int(d.V.sum()),
        "noTrade": int((~d.live).sum()),
        "delayed": int(d.delayed.sum()),
        "stuck": int(d.stuck.sum()),
    }
    rules = json.loads((HERE / "results.json").read_text())["tests"]
    orders = pd.read_csv(HERE / "orders.csv.gz", dtype={"code": str})
    nav = pd.read_csv(HERE / "curves.csv.gz")
    stats["accounts"] = {}
    for k, r in rules.items():
        b = orders[orders.rule == k]
        curve = nav[nav.rule == k]
        assert (b.raw_open <= b.budgeted_limit).all()
        assert (b.buy < b.sell).all()
        assert len(b) == r["account"]["counts"].get("buys", 0)
        assert curve.date.is_monotonic_increasing and curve.date.is_unique
        settle = 1e6 + math.fsum(b.pnl)
        assert (
            abs(settle - curve.nav.iloc[-1]) < 1e-6
            and abs(settle - r["account"]["nav"]) < 1e-6
        )
        grp = e[e[k]].dropna(subset=base.REFS)
        assert len(grp) == r["matched"] and grp.day.nunique() == r["dates"]
        for field in ["net", *base.REFS]:
            mean = grp.groupby("day")[field].mean().mean()
            target = r["net"] if field == "net" else r[field]["mean"]
            assert abs(mean - target) < 1e-10
        stats["accounts"][k] = {"trades": len(b), "end": settle}
    print(stats)
    (HERE / "audit.json").write_text(json.dumps(stats, indent=2) + "\n")


if __name__ == "__main__":
    audit()
