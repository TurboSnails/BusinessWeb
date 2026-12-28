"""Reprice target and matched peer executions using daily bars, outside the trading engine."""

import gzip
import json
import math
from collections import defaultdict

import numpy as np
import pandas as pd
from study350 import HERE, base, engine, lib


def fee(v, med, day, sell, mult):
    slip = (
        0.0005
        if med >= 1e9
        else 0.001
        if med >= 2e8
        else 0.002
        if med >= 5e7
        else 0.004
    )
    stamp = 0.001 if day < pd.Timestamp("2023-08-28") else 0.0005
    return v * (0.00001 + slip * mult + stamp * sell) + max(5, v * 0.00025)


def verify_stock(raw, cal, orders):
    audit = []
    err = []
    for code, group in raw.groupby("code"):
        d = group.set_index("date").reindex(cal)
        live = (
            (d.volume > 0)
            & d.is_suspended.eq(False).fillna(False)
            & (d.open_adj > 0)
            & (d.close_adj > 0)
        )
        limit = np.where(d.is_st.eq(True).fillna(False), 0.05, 0.1)
        if code.startswith(("300", "301")):
            limit[cal >= "2020-08-24"] = 0.2
        if code.startswith(("688", "689")):
            limit[:] = 0.2
        if code.startswith(("4", "8", "92")):
            limit[:] = 0.3
        can_buy = (
            live
            & (
                d.open
                < np.floor(d.ref_close * (1 + limit) * 100 + 0.500001) / 100 - 0.0049
            )
        ).to_numpy()
        can_sell = (
            live
            & (
                d.open
                > np.floor(d.ref_close * (1 - limit) * 100 + 0.500001) / 100 + 0.0049
            )
        ).to_numpy()
        med = d.amount.rolling(20, min_periods=10).median().shift().to_numpy()
        op, adj, close, ref = [
            d[c].to_numpy() for c in ("open", "open_adj", "close_adj", "ref_close")
        ]
        for r in orders.get_group(code).itertuples():
            i = cal.get_loc(r.sDate)
            start = cal.searchsorted(str(r.year))
            t = cal.get_loc(r.day)
            mult = 2 if r.mode == "double" else 1
            assert i == t + 1 + (r.mode == "late") and cal[i + 10] == pd.Timestamp(
                r.bDate
            )
            cap = math.floor(105 * ref[start] + 1e-6) / 100
            assert (
                can_buy[start]
                and op[start] <= cap + 1e-8
                and r.q == int(20000 / 1.01 / cap / 100) * 100
            )
            units = r.q * op[start] / adj[start]
            assert abs(units * close[t] - r.baseValue) < 1e-5
            qty = (
                math.floor(units * adj[i] / op[i] / 100 + 1e-7) * 100
                if can_sell[i]
                else 0
            )
            assert qty == r.sold
            main = r.mode == "normal" and r.rank == 0
            line = {
                "id": r.id,
                "code": code,
                "day": r.day,
                "sale": r.sDate,
                "planned": r.bDate,
                "initial": r.q,
                "sold": qty,
                "reaction": close[t] / close[t - 1] - 1,
                "gap": adj[i] / close[t] - 1,
                "marketMove": adj[i + 10] / adj[i] - 1
                if live.iloc[i] and live.iloc[i + 10]
                else None,
                "exitStatus": "sold"
                if qty
                else "limit"
                if live.iloc[i] and not can_sell[i]
                else "haltOrSize",
            }
            if main:
                audit.append(line)
            if not qty:
                assert r.increment == r.bought == r.fundQ == r.sale == 0
                err.append(0.0)
                continue
            sold = qty * op[i]
            net = sold - fee(sold, med[i], cal[i], True, mult)
            assert abs(net - r.sale) < 1e-5
            first = next((j for j in range(i + 10, len(cal)) if can_buy[j]), None)
            unknown = first is None or first > i + 30
            assert unknown == r.unrestored
            if main:
                line.update(
                    firstBuy=str(cal[first].date()) if first is not None else None,
                    blockedBy="upper"
                    if live.iloc[i + 10]
                    else "halt"
                    if not can_buy[i + 10]
                    else "",
                    wait=int(first - i - 10) if first is not None else None,
                )
                if first == i + 10:
                    line["blockedBy"] = ""
            if first is not None:
                due = sold * adj[first] / adj[i]
                n = math.ceil(due / op[first] / 100 - 1e-7) * 100
                if code.startswith(("688", "689")):
                    n = max(n, 200)
                actual = (
                    net - due - fee(n * op[first], med[first], cal[first], False, mult)
                )
                if main:
                    line["ifRestored"] = actual
            if unknown:
                result = (
                    net - sold * d.close_adj.iloc[: i + 31].dropna().iloc[-1] / adj[i]
                )
                assert r.bought == 0 and r.rebuyDate == str(cal[i + 30].date())
            else:
                result = actual
                assert r.bought == n and r.rebuyDate == str(cal[first].date())
                assert (
                    abs(
                        r.paid
                        - n * op[first]
                        - fee(n * op[first], med[first], cal[first], False, mult)
                    )
                    < 1e-5
                )
            err.append(abs(result - r.increment))
            assert err[-1] < 1e-5, (r.id, r.mode, err[-1])
    assert len(err) == orders.size().sum()
    return pd.DataFrame(audit).sort_values(["day", "code"]), max(err)


def verify_cash(z, cal, tests):
    etf = json.loads(gzip.decompress(engine.ETF.read_bytes()))
    tape = {
        pd.Timestamp(day): (op, cl) for day, op, cl, _, _ in etf["kline"]["510300_fqt0"]
    }
    income = [
        (pd.Timestamp(r["ex"]), pd.Timestamp(r["pay"]), r["per10"] / 10)
        for r in etf["fhsp"]["510300"]["dividends"]
    ]
    idx = {str(d.date()): i for i, d in enumerate(cal)}
    exposure = []
    errors = []
    for (mode, year), g in z.groupby(["mode", "year"]):
        cb = defaultdict(float)
        eb = defaultdict(float)
        for r in g.itertuples():
            if not r.sold:
                continue
            m = 2 if mode == "double" else 1
            i = idx[r.sDate]
            u = cal[i + 1]
            price = tape[u][0]
            cap = tape[cal[i]][1] * 1.05
            n = (
                int((r.sale - 5 * m) / (cap * (1 + m * 0.0008) * 100)) * 100
                if price <= cap
                else 0
            )
            assert n == r.fundQ
            gain = 0.0
            if n:
                h = next(
                    j
                    for j in range(i + 10, i + 31)
                    if tape[cal[j]][0] > 0.905 * tape[cal[j - 1]][1]
                )
                cost = price * n + m * max(5, price * n * 0.0008)
                v = tape[cal[h]][0] * n
                proceeds = v - m * max(5, v * 0.0008)
                gain = proceeds - cost
                assert str(cal[h].date()) == r.fundEndDate
                if r.rank == 0:
                    eb[u] -= cost
                    eb[cal[h + 1]] += proceeds
                for ex, pay, amt in income:
                    if u < ex <= cal[h]:
                        gain += amt * n
                        if r.rank == 0:
                            eb[pay] += amt * n
            errors.append(abs(gain - r.fundPnL))
            if r.rank == 0:
                cb[u] += r.sale
                cb[pd.Timestamp(r.rebuyDate)] -= r.paid
        for k in ["C", "E"]:
            days = sorted(set(cb) | set(eb))
            path = np.cumsum(
                [5000000] + [cb[d] + (eb[d] if k == "E" else 0.0) for d in days]
            )
            expected = tests[k]["cases"][mode]["annual"][str(year)]
            assert (
                abs(path.min() - expected["available"]) < 1e-5
                and abs(path[-1] - 5000000 - expected["cash"]) < 1e-5
            )
            exposure.append(
                {
                    "mode": mode,
                    "year": int(year),
                    "plan": k,
                    "required": float(5000000 - path.min()),
                    "cash": float(path[-1] - 5000000),
                }
            )
    assert max(errors) < 1e-5
    return exposure, max(errors)


def main():
    assert lib.CUT <= pd.Timestamp("2023-11-01")
    cond = [("date", ">=", pd.Timestamp("2012-10-01")), ("date", "<", lib.CUT)]
    path = base.store.market_dir("cn") / "prices.parquet"
    z = pd.read_csv(HERE / "orders.csv.gz", dtype={"id": str, "code": str})
    tests = json.loads((HERE / "results.json").read_text())["tests"]
    cal = pd.DatetimeIndex(
        pd.read_parquet(path, filters=cond, columns=["date"]).date.unique()
    ).sort_values()
    cols = [
        "code",
        "date",
        "open",
        "open_adj",
        "close_adj",
        "ref_close",
        "amount",
        "is_st",
        "is_suspended",
        "volume",
    ]
    raw = pd.read_parquet(
        path, columns=cols, filters=[*cond, ("code", "in", list(z.code.unique()))]
    )
    df, stock = verify_stock(raw, cal, z.groupby("code"))
    df.to_csv(HERE / "execution.csv", index=False)
    cash, fund = verify_cash(z, cal, tests)
    assert len(df) == tests["C"]["cases"]["normal"]["all"]["n"]
    out = {
        "checked": len(z),
        "stockMaxError": stock,
        "fundMaxError": fund,
        "cash": cash,
    }
    (HERE / "audit.json").write_text(json.dumps(out, indent=2) + "\n")
    print(len(z), stock, fund, df.exitStatus.value_counts().to_dict())
    print(df[df.wait.gt(20)].to_string(index=False))


if __name__ == "__main__":
    main()
