"""Reconstruct trading on filtered raw bars. No Market or order helper from run236."""

import math
import sys
from pathlib import Path

import numpy as np
import pandas as pd

HERE = Path(__file__).resolve().parent
sys.path[:0] = [
    str(HERE.parents[2] / "research-py"),
    str(HERE.parent / "short-term-forced-2026-12-26"),
]
from factorlab import store
from factorlab.backtest import cost_model
from replay233 import p2

from source236 import read, source


def csv(name):
    return pd.read_csv(
        HERE / name, dtype={k: str for k in ("id", "code", "result_id", "revision")}
    )


def docs():
    docs = {
        r["id"]: r
        for f in ("documents", "extra")
        for r in read(HERE / (f + ".json.gz"))
    }
    terms = csv("terms.csv").merge(
        csv("outcomes.csv"), on="id", how="outer", validate="one_to_one"
    )
    assert len(terms) == terms.result_id.nunique() == 87
    assert {r["id"] for r in source() if r["group"] == "formal"} == set(terms.id)
    for r in terms.itertuples():
        for uid, d in [
            (r.id, r.published),
            (r.result_id, r.release),
            (r.revision if pd.notna(r.revision) else r.id, r.updated),
        ]:
            doc = docs[uid]
            assert len(doc["sha256"]) == 64 and doc["code"] == r.code
            assert d == max(doc["stamp"][:10], doc["path"].split("/")[1])
        assert r.published <= r.updated < r.release
        if pd.notna(r.expiry):
            assert r.updated <= r.expiry <= r.release
        assert (r.scope == "partial") == bool(r.cap > 0 and r.tendered_partial > 0)
    return terms.set_index("id")


def near(x, y):
    assert math.isclose(x, y, abs_tol=1e-8, rel_tol=1e-11), (x, y)


def debit(v, rate):
    return v * rate + max(5 - v * 0.00025, 0)


def main():
    offers = docs()
    e = csv("events.csv.gz")
    cal = csv("calendar.csv.gz")
    dates = pd.DatetimeIndex(csv("curves.csv.gz").date.unique()).sort_values()
    stop = min(store.lockbox_start("cn"), pd.Timestamp("2023-11-01"))
    assert dates.max() < stop
    codes = sorted(set(e.code) | set(cal.code))
    raw = pd.read_parquet(
        store.market_dir("cn") / "prices.parquet",
        columns=[
            "date",
            "code",
            "volume",
            "amount",
            "is_suspended",
            "is_st",
            "ref_close",
            "open",
            "close",
            "open_adj",
            "close_adj",
        ],
        filters=[
            ("date", ">=", pd.Timestamp("2014-09-01")),
            ("date", "<", stop),
            ("code", "in", codes),
        ],
    )
    assert raw.date.max() < stop
    days = pd.DatetimeIndex(raw.date.unique()).sort_values()
    assert days[(days >= dates.min()) & (days <= dates.max())].equals(dates)
    market = {}
    for code, g in raw.groupby("code", observed=True):
        a = g.set_index("date").reindex(days)
        ratio = np.where(a.is_st.fillna(False), 0.05, 0.1)
        if code.startswith(("300", "301")):
            ratio[days >= "2020-08-24"] = 0.2
        if code.startswith(("688", "689")):
            ratio[:] = 0.2
        live = (
            (a.volume > 0) & ~a.is_suspended.fillna(True) & (a.open > 0) & (a.close > 0)
        )
        a["v"] = a.volume.where(live)
        a["up"] = live & (
            a.open.round(2) < np.floor(a.ref_close * (1 + ratio) * 100 + 0.500001) / 100
        )
        a["down"] = live & (
            a.open.round(2) > np.floor(a.ref_close * (1 - ratio) * 100 + 0.500001) / 100
        )
        med = a.amount.shift().rolling(20, min_periods=10).median()
        a["slip"] = np.select(
            [med >= 1e9, med >= 2e8, med >= 5e7], [0.0005, 0.001, 0.002], 0.004
        )
        market[code] = a
    for r in cal.itertuples():
        t = days.searchsorted(pd.Timestamp(r.expiry), side="right") - 6
        assert r.day == str(days[t].date()) and r.updated <= r.day
        price = market[r.code].close.iloc[t] if r.code in market else np.nan
        assert (
            np.isclose(price, r.close, equal_nan=True)
            and (price < r.offer) == r.discount
        )
    fees = cost_model("cn")
    for r in e.itertuples():
        i = days.get_loc(r.buy)
        if r.rule in "IFR":
            assert i == days.searchsorted(pd.Timestamp(r.date), side="right") + int(
                r.rule == "R"
            )
        else:
            assert i + 4 == days.searchsorted(pd.Timestamp(r.expiry), side="right") - 1
        a = market[r.code]
        b = a.iloc[i - 11 : i]
        assert b.v.notna().all() == r.pattern_valid
        assert (
            bool(p2(b.v.to_numpy(), np.sign((b.close - b.open).to_numpy()[1:]))) == r.V
        )
        if r.rule in "IFR":
            for lag, multiple, value in [
                (0, 1, r.net),
                (1, 1, r.late_net),
                (0, 2, r.stress),
            ]:
                u = i + lag
                buy = a.iloc[u]
                if not buy.up:
                    near(0, value)
                    continue
                j = next(j for j in range(u + 10, u + 31) if a.down.iloc[j])
                initial = buy.open_adj * (
                    1 + fees.rates(days[u])[0] + buy.slip * multiple
                )
                final = a.open_adj.iloc[j] * (
                    1 - fees.rates(days[j])[1] - a.slip.iloc[j] * multiple
                )
                near(final / initial - 1, value)
    trades = csv("settled.csv.gz")
    changed = 0
    diagnostics = []
    for r in trades.itertuples():
        term = offers.loc[r.id]
        a = market[r.code]
        i = days.get_loc(r.entry)
        assert i == days.searchsorted(
            pd.Timestamp(term.expiry), side="right"
        ) - 5 + int(r.scenario == "late")
        assert days[i + 1] <= pd.Timestamp(term.expiry)
        buy = a.iloc[i]
        mult = 2 if r.scenario == "stress" else 1
        limit = min(term.offer - 0.01, math.floor(buy.ref_close * 105 + 1e-8) / 100)
        lots = (
            math.floor(20000 / (101 * limit))
            if buy.up and buy.open * (1 + mult * buy.slip) <= limit + 1e-9
            else 0
        )
        near(limit, r.limit)
        n = 100 * lots
        assert r.qty == n
        if not n:
            near(r.net, 0)
            continue
        cost = n * buy.open * (1 + mult * buy.slip) + debit(
            n * buy.open, fees.rates(days[i])[0]
        )
        near(cost, r.paid)
        q = 0
        j = i + 10
        if r.rule == "T":
            j = max(j, days.searchsorted(pd.Timestamp(term.release), side="right"))
            if term.effective:
                q = (
                    n
                    if term.scope == "full"
                    else int(n * min(1, term.cap / term.tendered_partial))
                )
                if (
                    term.scope == "partial"
                    and int(n * min(1, term.cap / (term.tendered_partial + n))) != q
                ):
                    changed += 1
        assert r.accepted == q
        if n > q:
            while not a.down.iloc[j]:
                j += 1
        assert str(days[j].date()) == r.exit
        factor = (a.open_adj / a.open).iloc[i : j + 1].dropna()
        assert np.allclose(factor, factor.iloc[0], atol=1e-10, rtol=1e-8)
        sale = 0
        if n > q:
            v = (n - q) * a.open.iloc[j]
            sale = v * (1 - mult * a.slip.iloc[j]) - debit(v, fees.rates(days[j])[1])
        tender = q * term.offer
        cash = tender - max(5, tender * (0.005 if mult == 2 else 0.002)) if q else 0
        near(cash, r.tender_cash)
        near(sale, r.market)
        near((cash + sale) / cost - 1, r.net)
        near(
            (n * term.offer - max(5, n * term.offer * (0.005 if mult == 2 else 0.002)))
            / cost
            - 1,
            r.naive,
        )
        if r.scenario == "main" and r.rule == "T":
            assert term.scope == "partial" and term.effective
            later = max(
                j, days.searchsorted(pd.Timestamp(term.release), side="right") + 5
            )
            while q < n and not a.down.iloc[later]:
                later += 1

            def scenario_pnl(shares, exit_idx, n=n, term=term, buy=buy, a=a, cost=cost):
                residual = n - shares
                payout = shares * term.offer
                if shares:
                    payout -= max(5, 0.002 * payout)
                if residual:
                    gross = (
                        residual * buy.open * a.open_adj.iloc[exit_idx] / buy.open_adj
                    )
                    payout += gross * (1 - a.slip.iloc[exit_idx]) - debit(
                        gross, fees.rates(days[exit_idx])[1]
                    )
                return payout - cost

            own = min(n, n * int(term.cap) // (int(term.tendered_partial) + n))
            near(scenario_pnl(q, j), r.pnl)
            diagnostics.append(
                {
                    "id": r.id,
                    "code": r.code,
                    "full": q == n,
                    "paid": cost,
                    "allocation": q / n,
                    "tender_pnl": cash - cost * q / n,
                    "residual_pnl": sale - cost * (n - q) / n,
                    "own_qty": own,
                    "own_pnl": scenario_pnl(own, j),
                    "later_exit": days[later],
                    "later_pnl": scenario_pnl(q, later),
                }
            )
    df = pd.DataFrame(diagnostics)
    df.to_csv(HERE / "diagnostics.csv", index=False)
    print(df.groupby("full").sum(numeric_only=True))
    print(
        "late release return",
        (df.later_pnl / df.paid).sum()
        / len(trades.query("rule=='T' and scenario=='main'")),
    )
    print(
        "verified",
        len(offers),
        len(cal),
        len(e),
        len(trades),
        "own order changes allocation",
        changed,
    )


if __name__ == "__main__":
    main()
