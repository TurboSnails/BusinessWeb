"""Reconstruct the target executions directly from daily bars, independently of Engine.legs."""

import json
import math
from decimal import Decimal

import numpy as np
import pandas as pd
from source325 import source
from study325 import HERE, base, lib

# isort: split
from audit320 import p2, slip


def history(e, dates):
    raw, _ = source()
    by = {}
    for r in raw.itertuples():
        d = dates[dates.get_indexer([pd.Timestamp(r.date)], method="bfill")[0]]
        by.setdefault((r.code, d), []).append(r.id)
    docs = {d["id"]: d["quotes"] for d in json.loads((HERE / "docs.json").read_text())}
    for r in e.itertuples():
        assert by[r.code, pd.Timestamp(r.day)] == [str(r.id)]
        assert r.S + r.C == 1
        assert r.kind == ("S" if r.S else "C")
        if r.S:
            prices = docs[str(r.id)]
            assert len(prices) == r.qcount
            if len(prices) == 1:
                assert prices[0] == r.quote
                ratio = Decimal(str(r.quote)) / Decimal(str(r.closing))
                assert r.group == (
                    "L"
                    if ratio <= Decimal("0.9")
                    else "H"
                    if ratio >= Decimal("1.1")
                    else "M"
                )
            else:
                assert r.group == "N" and pd.isna(r.quote)
        else:
            assert r.group == "C" and pd.isna(r.quote)
        assert all(getattr(r, k) == (r.group == k) for k in "HML")


def audit():
    assert lib.CUT <= pd.Timestamp("2023-11-01")
    e = pd.read_csv(HERE / "events.csv.gz", dtype={"code": str})
    filters = [("date", ">=", pd.Timestamp("2008-01-01")), ("date", "<", lib.CUT)]
    path = base.store.market_dir("cn") / "prices.parquet"
    dates = pd.DatetimeIndex(
        pd.read_parquet(path, columns=["date"], filters=filters).date.unique()
    ).sort_values()
    history(e, dates)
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
            assert b.close.iloc[t] == r.closing
            assert p2(b.iloc[t - 10 : t + 1]) == r.V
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
                assert (j == i + 10) == r.ontime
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
        flows = b.groupby("sell").apply(
            lambda q: (q.paid + q.pnl).sum(), include_groups=False
        ).reindex(curve.date, fill_value=0) - b.groupby("buy").paid.sum().reindex(
            curve.date, fill_value=0
        )
        np.testing.assert_allclose(
            1e6 + flows.cumsum(), curve.nav * (1 - curve.exposure), rtol=0, atol=1e-6
        )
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
