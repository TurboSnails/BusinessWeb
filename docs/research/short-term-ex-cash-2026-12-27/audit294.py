"""Check states, fills, realized returns and summaries without importing the strategy."""

import json
from decimal import Decimal
from pathlib import Path

import numpy as np
import pandas as pd

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]


def check():
    src = ROOT / "research-py/factor-data/cn/prices.parquet"
    z = pd.read_csv(
        HERE / "priced.csv.gz",
        dtype={"code": str, "cash10": str},
        parse_dates=["record", "ex", "end"],
    )
    stats = json.loads((HERE / "results.json").read_text())
    names = z.code.unique().tolist()
    raw = pd.read_parquet(
        src,
        columns=[
            "code",
            "date",
            "open",
            "close",
            "open_adj",
            "amount",
            "volume",
            "ref_close",
            "is_suspended",
            "is_st",
        ],
        filters=[
            ("date", ">=", pd.Timestamp("2015-07-01")),
            ("date", "<", pd.Timestamp("2023-11-01")),
        ],
    )
    days = pd.DatetimeIndex(sorted(raw.date.unique()))
    raw = raw[raw.code.isin(names)].set_index(["date", "code"]).sort_index()
    amount = raw.amount.unstack().reindex(days)
    adv = amount.shift(1).rolling(20, min_periods=10).median()

    def slip(day, code):
        v = adv.at[day, code]
        return (
            0.0005 if v >= 1e9 else 0.001 if v >= 2e8 else 0.002 if v >= 5e7 else 0.004
        )

    def get(dates):
        return raw.reindex(pd.MultiIndex.from_arrays([dates, z.code])).reset_index(
            drop=True
        )

    ex = get(z.ex)
    prior = get(z.record)
    assert not z.duplicated(["code", "ex"]).any()
    assert (prior.volume > 0).all() and (ex.volume > 0).all()
    assert np.allclose(ex.close, z.close) and np.allclose(prior.close, z.prev)
    i = days.get_indexer(z.ex)
    assert (days[i - 1] == z.record).all()
    for p, c, ref, cash, state, is_high in zip(
        prior.close, ex.close, ex.ref_close, z.cash10, z.state, z.high, strict=True
    ):
        a, b, r, d = [Decimal(str(v)) for v in (p, c, ref, cash)]
        dist = (a - b) * 10
        assert abs((a - r) * 10 - d) <= Decimal(".1")
        assert state == ("W" if dist >= d else "F" if dist <= 0 else "M")
        assert is_high == (10 * d >= 3 * a)
    purchase = get(days[i + 1])

    def ok(q, day, code, buy):
        if (
            pd.isna(q.is_suspended)
            or q.is_suspended
            or not q.volume > 0
            or not q.open > 0
            or not q.ref_close > 0
        ):
            return False
        ratio = 5 if pd.notna(q.is_st) and q.is_st else 10
        if code.startswith("68") or (
            code.startswith("30") and day >= pd.Timestamp("2020-08-24")
        ):
            ratio = 20
        ref = round(q.ref_close * 100)
        limit = (ref * (100 + (ratio if buy else -ratio)) + 50) // 100
        return round(q.open * 100) < limit if buy else round(q.open * 100) > limit

    sale = get(z.end)
    errors = []
    deviations = []
    for j, (b, s, r) in enumerate(
        zip(purchase.itertuples(), sale.itertuples(), z.itertuples(), strict=True)
    ):
        day = days[i[j] + 1]
        assert ok(b, day, r.code, True) == (r.status != 1), (day, r.code, r.status)
        if r.status == 1:
            assert r.gross == r.net == 0
            continue
        if r.status == 2:
            continue
        due = i[j] + 6
        end = days.get_loc(r.end)
        assert due <= end <= due + 20 and ok(s, r.end, r.code, False)
        for dd in days[due:end]:
            if (dd, r.code) in raw.index:
                assert not ok(raw.loc[(dd, r.code)], dd, r.code, False)
        gross = s.open_adj / b.open_adj - 1
        unadj = s.open / b.open - 1
        assert abs(r.gross - gross) < 1e-9 and abs(r.rawGross - unadj) < 1e-9
        if abs(gross - unadj) > 1e-6:
            deviations.append(
                [r.code, str(day.date()), str(r.end.date()), gross, unadj]
            )
        levy = 0.0005 if r.end >= pd.Timestamp("2023-08-28") else 0.001
        net = (1 + gross) * (1 - 0.00026 - levy - slip(r.end, r.code)) / (
            1 + 0.00026 + slip(day, r.code)
        ) - 1
        errors.append(abs(net - r.net))
    assert max(errors) < 1e-9
    fills = pd.read_csv(
        HERE / "fills.csv.gz", dtype={"code": str}, parse_dates=["buy", "sell"]
    )
    curve = pd.read_csv(HERE / "accounts.csv.gz")
    checks = {}
    for k, result in stats["results"].items():
        pool = z[z.high] if k.startswith("H") else z
        if k[-1] != "A":
            pool = pool[pool.state == k[-1]]
        g = pool.dropna(subset=["style", "industry", "tape"])
        grouped = g.groupby("ex").net.mean()
        assert result["n"] == len(g) and result["days"] == len(grouped)
        assert abs(grouped.mean() - result["net"]) < 1e-9
        for name in ("style", "industry", "tape"):
            a = g.groupby("ex")[name].mean()
            v = (
                a.reindex(
                    days[(days >= a.index.min()) & (days <= a.index.max())],
                    fill_value=a.mean(),
                ).to_numpy()
                - a.mean()
            )
            variance = (np.convolve(v, np.ones(26)) ** 2).sum() / 26
            assert (
                abs(a.mean() * len(a) / np.sqrt(variance) - result[name]["t_hac"])
                < 1e-7
            )
        tr = fills[fills.rule == k]
        c = curve[curve.rule == k]
        assert result["account"]["open"] == 0
        assert abs(tr.profit.sum() + 1e6 - c.nav.iloc[-1]) < 0.01
        assert (
            abs((c.nav / c.nav.cummax() - 1).min() - result["account"]["maxDD"]) < 1e-8
        )
        checks[k] = {
            "matched": len(g),
            "fills": len(tr),
            "accountProfit": tr.profit.sum(),
        }
    out = {
        "events": len(z),
        "priced": len(errors),
        "maxError": max(errors),
        "otherActions": deviations,
        "checks": checks,
    }
    (HERE / "audit.json").write_text(json.dumps(out, indent=2) + "\n")
    print(len(z), len(errors), len(deviations), max(errors))


if __name__ == "__main__":
    check()
