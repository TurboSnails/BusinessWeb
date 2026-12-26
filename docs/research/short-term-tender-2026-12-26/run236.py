"""L-236. Freeze instructions before reading settlement results."""

import gzip
import json
import math
import sys

import numpy as np
import pandas as pd

from source236 import HERE, source

PREV = HERE.parent / "short-term-stake-2026-12-25"
sys.path.insert(0, str(PREV))
import stake215 as lib

base = lib.base
REFS = lib.REFS


def write(name, obj):
    data = (
        json.dumps(
            obj,
            ensure_ascii=False,
            allow_nan=False,
            indent=2,
            default=lambda a: a.item(),
        )
        + "\n"
    ).encode()
    (HERE / name).write_bytes(data)


def save(name, f):
    (HERE / name).write_bytes(gzip.compress(f.to_csv(index=False).encode(), mtime=0))


RULES = "IFRNT"


def table(file, dates=()):
    return pd.read_csv(
        HERE / file,
        dtype={k: str for k in ["code", "id", "result_id", "revision"]},
        parse_dates=list(dates),
    )


def align(m):
    x = pd.DataFrame(
        [r for r in source() if r["group"] in ("intent", "formal", "result")]
    )
    x["date"] = pd.to_datetime(x.date)
    x["t"] = (
        m.days.searchsorted(x.date, side="right")
        - 1
        + (x.group == "result").astype(int)
    )
    x = x.drop_duplicates(["code", "t", "group"])
    terms = (
        table("terms.csv", ["published", "updated", "expiry"])
        .dropna(subset=["expiry"])
        .copy()
    )
    terms["t"] = m.days.searchsorted(terms.expiry, side="right") - 6
    assert (terms.updated <= m.days[terms.t]).all()
    terms["date"] = terms.updated
    terms["group"] = "deadline"
    prices = pd.read_parquet(
        lib.store.market_dir("cn") / "prices.parquet",
        columns=["date", "code", "close"],
        filters=[
            ("code", "in", terms.code.unique().tolist()),
            ("date", ">=", pd.Timestamp("2015-01-01")),
            ("date", "<", lib.CUT),
        ],
    )
    terms["day"] = m.days[terms.t]
    terms = terms.merge(
        prices.rename(columns={"date": "day"}),
        on=["code", "day"],
        how="left",
        validate="many_to_one",
    )
    terms["discount"] = terms.close < terms.offer
    save("calendar.csv.gz", terms)
    z = pd.concat([x, terms[terms.discount]], ignore_index=True)
    z["day"] = m.days[z.t]
    z["buy"] = m.days[z.t + 1]
    z["j"] = m.codes.get_indexer(z.code)
    z["weekend"] = ~z.date.isin(m.days)
    assert (z.buy > z.date).all() and z.t.max() + 32 <= m.last
    return z


def size_order(offer, ref, opening, slip, code, canbuy):
    if not canbuy or not np.isfinite(ref) or not 0 < opening:
        return 0, 0.0
    ceiling = min(math.floor(ref * 105 + 1e-8), round(offer * 100) - 1) / 100
    qty = (
        lib.lots(20000, ceiling, code) if opening * (1 + slip) <= ceiling + 1e-9 else 0
    )
    return qty, ceiling


def orders(m, z, ref, op):
    rows = []
    for scenario, delay, w in [("main", 0, 1), ("late", 1, 1), ("stress", 0, 2)]:
        for r in z.itertuples():
            i = r.t + 1 + delay
            j = r.j
            opening = op[i, j]
            slip = m.slip[i, j] * w
            qty, limit = size_order(
                r.offer, ref[i, j], opening, slip, r.code, m.buy[i, j]
            )
            cost = (
                opening * qty * (1 + slip) + lib.fee(qty * opening, m.rb[i])
                if qty
                else 0
            )
            assert cost <= 20000 and m.days[i + 1] <= r.expiry
            rows.append(
                {
                    "id": r.id,
                    "code": r.code,
                    "t": r.t,
                    "j": j,
                    "i": i,
                    "entry": m.days[i],
                    "offer": r.offer,
                    "opening": opening,
                    "limit": limit,
                    "qty": qty,
                    "paid": cost,
                    "scenario": scenario,
                    "slip": w,
                    "scope": r.scope,
                    "cap": r.cap,
                }
            )
    return pd.DataFrame(rows)


def allocation(scope, effective, cap, applications, qty):
    if not effective:
        return 0
    if scope == "full":
        return qty
    assert cap > 0 and applications > 0 and scope == "partial"
    return min(qty, qty * int(cap) // int(applications))


def tender_cash(q, price, stress):
    if q == 0:
        return 0.0
    amount = q * price
    return amount - max(5, amount * (0.005 if stress else 0.002))


def settle(m, op, instructions):
    results = table("outcomes.csv", ["release"])
    x = instructions.merge(results, on="id", how="left", validate="many_to_one")
    assert x.release.notna().all()
    out = []
    for r in x.itertuples():
        accepted = allocation(r.scope, r.effective, r.cap, r.tendered_partial, r.qty)
        due = r.i + 10
        for k in "NT":
            q = accepted if k == "T" else 0
            j = r.j
            start = (
                max(due, m.days.searchsorted(r.release, side="right"))
                if k == "T"
                else due
            )
            sell = m.next_sell[start, j] if r.qty > q else start
            assert sell <= m.last
            cash = tender_cash(q, r.offer, r.slip == 2)
            actual = 0.0
            gross = 0.0
            naive = 0.0
            adj = 1.0
            if r.qty:
                if q < r.qty:
                    actual = (r.qty - q) * r.opening * m.o[sell, j] / m.o[r.i, j]
                    adj = (m.o[sell, j] / op[sell, j]) / (m.o[r.i, j] / r.opening)
                gross = (q * r.offer + actual) / (r.qty * r.opening) - 1
                naive = tender_cash(r.qty, r.offer, r.slip == 2) / r.paid - 1
            market = (
                actual * (1 - r.slip * m.slip[sell, j]) - lib.fee(actual, m.rs[sell])
                if actual
                else 0.0
            )
            pnl = cash + market - r.paid
            out.append(
                {
                    **r._asdict(),
                    "rule": k,
                    "accepted": q,
                    "tender_cash": cash,
                    "market": market,
                    "gross": gross,
                    "net": pnl / r.paid if r.qty else 0.0,
                    "naive": naive,
                    "pnl": pnl,
                    "sell": sell,
                    "exit": m.days[sell],
                    "adjustment": adj,
                    "exit_open": op[sell, j],
                }
            )
    return pd.DataFrame(out).drop(columns="Index")


def book(m, z):
    days = m.days[m.days.searchsorted("2015-01-01") : m.last + 1]
    idx = m.days.get_indexer(days)
    flow = np.zeros(len(idx))
    asset = flow.copy()
    spend = flow.copy()
    for r in z[z.qty > 0].itertuples():
        hold = (idx >= r.i) & (idx < r.sell)
        asset[hold] += r.qty * r.opening * m.close_ff[idx[hold], r.j] / m.o[r.i, r.j]
        spend[idx == r.i] += r.paid
        flow[idx == r.sell] += r.market + r.tender_cash
    cash = 1e6 + np.cumsum(flow - spend)
    assert np.all(cash - flow >= -1e-8)
    nav = cash + asset
    assert abs(nav[-1] - 1e6 - z.pnl.sum()) < 1e-6 and asset[-1] == 0
    summary = {
        "nav": nav[-1],
        "net_profit": nav[-1] - 1e6,
        "counts": {"buys": int((z.qty > 0).sum())},
        "end_positions": 0,
        "mean_exposure": (asset / nav).mean(),
        "maxdd": (nav / np.maximum.accumulate(nav) - 1).min(),
        "cagr": (nav[-1] / 1e6) ** (365.25 / (days[-1] - days[0]).days) - 1,
    }
    return pd.DataFrame({"nav": nav, "exposure": asset / nav}, index=days), summary


def replace_returns(z, trades):
    x = z.set_index("id").copy()
    for scenario, col, suffix in [
        ("main", "net", ""),
        ("late", "late_net", "_late"),
        ("stress", "stress", "_double"),
    ]:
        b = trades[trades.scenario == scenario].set_index("id").loc[x.index]
        for ref in REFS:
            for s in ["", "_both", "_zero"] if not suffix else [suffix]:
                x[ref + s] += b.net - x[col]
        x[col] = b.net
        if scenario == "main":
            x["gross"] = b.gross
            x["status"] = (b.qty == 0).astype(int)
    return x.reset_index()


def main():
    assert lib.CUT <= pd.Timestamp("2023-11-01") and lib.H == 10
    m = lib.Market()
    a = align(m)
    e = lib.price(m, a[a.j >= 0])
    a["eligible"] = pd.MultiIndex.from_frame(a[["group", "id"]]).isin(
        pd.MultiIndex.from_frame(e[["group", "id"]])
    )
    save("signals.csv.gz", a)
    save("market.csv.gz", e)
    print(a.groupby("group").eligible.agg(["size", "sum"]), flush=True)
    ref, op = lib.matrix(m)
    due = e[e.group == "deadline"]
    ins = orders(m, due, ref, op)
    save("instructions.csv.gz", ins)
    report = settle(m, op, ins)
    save("settled.csv.gz", report)
    print(report.groupby(["scenario", "rule"]).net.agg(["size", "mean"]), flush=True)
    curves = []
    orders_std = []
    events = []
    stats = {}
    for k, g in zip(
        RULES, ["intent", "formal", "result", "deadline", "deadline"], strict=True
    ):
        z = e[e.group == g].copy()
        trade = report[report.rule == k]
        if k in "NT":
            z = replace_returns(z, trade)
        events.append(z.assign(rule=k))
        r = base.evaluate(m, z)
        if r["dates"] < 11:
            r.update(p=1.0, screen=False)
        assert not r["screen"]
        d = z.dropna(subset=REFS).groupby("day").net.mean()
        pat = (
            z[z.pattern_valid & z.pattern_other.notna()]
            .groupby("day")[["V", "pattern_other"]]
            .mean()
        )
        r.update(
            median=d.median(),
            pre=d[d.index.year < 2021].mean(),
            post=d[d.index.year >= 2021].mean(),
            drop3=d.sort_values().iloc[:-3].mean(),
            p2=pat.V.mean() if len(pat) else None,
            peer=pat.pattern_other.mean() if len(pat) else None,
            pattern_days=len(pat),
            stress=z.groupby("day").stress.mean().mean(),
            watch=False,
        )
        for delay, key in enumerate(["account", "late_account"]):
            if k in "NT":
                c, r[key] = book(
                    m, trade[trade.scenario == ("late" if delay else "main")]
                )
            else:
                w, c, r[key] = lib.account(m, z, ref, op, delay)
                audit = lib.simulate(m, z, ref, op, delay)
                assert (
                    not r[key]["end_positions"]
                    and abs(r[key]["nav"] - audit["nav"]) < 1e-6
                    and audit["counts"] == r[key]["counts"]
                )
                orders_std.append(w.assign(rule=k, delay=delay))
            curves.append(c.reset_index(names="date").assign(rule=k, delay=delay))
        stats[k] = r
        print(k, r["n"], r["dates"], r["net"], r["p"], flush=True)
    for k, p in lib.holm({k: r["p"] for k, r in stats.items()}).items():
        stats[k]["holm"] = p
    save("orders.csv.gz", pd.concat(orders_std))
    save("curves.csv.gz", pd.concat(curves))
    save("events.csv.gz", pd.concat(events))
    write("results.json", {"tests": stats})


if __name__ == "__main__":
    main()
