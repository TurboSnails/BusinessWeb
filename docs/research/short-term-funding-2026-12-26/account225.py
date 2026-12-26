"""Reallocate available cash forward in time; do not infer room from later bond trades."""

import json
import math
import sys
from collections import defaultdict
from datetime import date

import numpy as np
import pandas as pd

from events225 import (
    ACCOUNT,
    HERE,
    LAST,
    STOP,
    C,
    X,
    rate_data,
    save,
    signals,
    table,
    tapes,
    trade,
)

sys.path.insert(0, str(X))
sys.path.insert(0, str(C))
from book223 import inputs
from cash224 import interest
from overlay224 import allocate


def cb_order(x, idx, occupied, assigned, slots):
    k = x["code"]
    if k in assigned:
        return "same_open"
    if occupied.get(k, -1) >= idx:
        return "held" if occupied[k] > idx else "handoff"
    if not slots:
        return "cash"
    assigned.add(k)
    return "fill" if "buy" in x else "no_fill"


def schedule(ds, rows, rates, key, mode, case):
    ix = {d: i for i, d in enumerate(ds)}
    pending = defaultdict(list)
    if mode == "joint":
        for r in rows:
            if r["entry"] in ix:
                pending[ix[r["entry"]]].append(r)
    lag = int(case == "late")
    fee = 0.0006 if case == "double" else 0.0003
    duration = {}
    if key:
        whole, rf = rate_data()
        sig = signals(whole, rf, "em")
        q, div = tapes(key[1:])
        for s, d in enumerate(whole):
            if d in ix and d <= STOP and sig[s][0] == key[0]:
                i = ix[d] + 1 + lag
                # Use full history to value the prior close.
                duration[i] = dict(trade(whole, q, div, s + 1 + lag, fee), signal=d)
    cash = 1000000.0
    busy = {}
    sales = np.zeros(len(ds))
    value = np.zeros((2, len(ds)))
    accrued = np.zeros(len(ds))
    coupon = 0.0
    journal = []
    nav = []
    for i, d in enumerate(ds):
        before = cash
        seen = set()
        reserved = 0
        for r in sorted(
            pending[i], key=lambda r: (-r["size"], r["code"], r["leg"] != "N")
        ):
            status = cb_order(r, i, busy, seen, before >= reserved + 1e5)
            rec = {"entry": d, "code": r["code"], "leg": r["leg"], "status": status}
            journal.append(rec)
            if status not in ["fill", "no_fill"]:
                continue
            reserved += 1e5
            if status == "no_fill":
                continue
            qty = 10 * math.floor(10000 / (r["cap"] * 1.0015))
            paid = qty * r["buy"] * 1.0015
            receipt = qty * r["sell"] * 0.9985
            j = ix[r["end"]]
            busy[r["code"]] = j
            value[0, i:j] += qty * np.array(r["marks"])
            sales[j] += receipt
            cash -= paid
            rec.update(qty=qty, end=r["end"], paid=paid, pnl=receipt - paid)
        if i in duration:
            u = duration[i]
            rec = {"entry": d, "code": key[1:], "leg": "G", "signal": u["signal"]}
            journal.append(rec)
            if busy.get("G", -1) >= i:
                rec["status"] = "busy"
            elif before - reserved < 2e5:
                rec["status"] = "cash"
            elif not u["filled"]:
                rec["status"] = "no_fill"
            else:
                j = ix[u["end"]]
                qty = 100 * math.floor(2000 / (u["cap"] * (1 + fee)))
                paid = qty * u["buy"] * (1 + fee)
                receipt = qty * (u["sell"] * (1 - fee) + u["div"])
                assert 0 < paid <= 200000
                cash -= paid
                value[1, i:j] += qty * np.array(u["marks"])
                sales[j] += receipt
                busy["G"] = j
                rec.update(
                    qty=qty,
                    paid=paid,
                    end=u["end"],
                    pnl=receipt - paid,
                    status="fill",
                    dividend=u["div"] * qty,
                    buy_share=qty / (100 * q[d][4]),
                    sell_share=qty / (100 * q[u["end"]][4]),
                )
        assert cash >= -1e-6
        principal = 0
        if i + 2 < len(ds):
            principal = allocate(cash, d)
            span = (date.fromisoformat(ds[i + 2]) - date.fromisoformat(ds[i + 1])).days
            accrued[i + 2] = interest(rates["em_H1"][d], span, principal) / 100
        free = cash
        cash += sales[i]
        coupon += accrued[i]
        nav.append(
            {
                "day": d,
                "free": free,
                "cash": cash,
                "cb": value[0, i],
                "gov": value[1, i],
                "repo": principal,
                "income": accrued[i],
                "nav": cash + value[:, i].sum() + coupon,
            }
        )
    f = pd.DataFrame(
        journal,
        columns=[
            "signal",
            "entry",
            "end",
            "code",
            "leg",
            "status",
            "qty",
            "paid",
            "pnl",
            "dividend",
            "buy_share",
            "sell_share",
        ],
    )
    d = pd.DataFrame(nav)
    assert (
        value[:, -1].sum() == 0
        and abs(d.nav.iloc[-1] - 1e6 - coupon - f.pnl.sum()) < 1e-5
    )
    return f, d


def metrics(f, d):
    x = d.nav
    dd = x / x.cummax() - 1
    bottom = dd.idxmin()
    years = (date.fromisoformat(LAST) - date.fromisoformat(ACCOUNT)).days / 365.25
    g = f[f.leg == "G"]
    return {
        "profit": x.iloc[-1] - 1e6,
        "cagr": (x.iloc[-1] / 1e6) ** (1 / years) - 1,
        "dd": dd.min(),
        "peak": d.day[x.loc[:bottom].idxmax()],
        "trough": d.day[bottom],
        "cb_n": int((f.leg.ne("G") & f.status.eq("fill")).sum()),
        "repo": d.income.sum(),
        "gov": g.pnl.sum(),
        "cb": f[f.leg != "G"].pnl.sum(),
        "orders": g.status.value_counts().to_dict(),
        "capacity": float(g[["buy_share", "sell_share"]].max().max())
        if g.status.eq("fill").any()
        else 0.0,
        "over_one": int((g[["buy_share", "sell_share"]].max(axis=1) > 0.01).sum()),
    }


def compare(f, d, g, b):
    m = metrics(f, d)
    r = metrics(g, b)

    def changes(y):
        return y.nav.diff().fillna(y.nav.iloc[0] - 1e6).groupby(y.day.str[:7]).sum()

    old = changes(b)
    new = changes(d)
    months = pd.DataFrame({"base": old, "with_fund": new, "delta": new - old})
    diff = (d.nav - b.nav).set_axis(d.day)

    def ids(orders):
        z = orders[orders.leg.ne("G") & orders.status.eq("fill")]
        return z.set_index(["leg", "code"]).pnl

    delta = ids(f).subtract(ids(g), fill_value=0.0)
    bridge = delta[delta.abs() > 1e-7]
    assert abs(bridge.sum() - (m["cb"] - r["cb"])) < 1e-5
    m.update(
        delta=m["profit"] - r["profit"],
        loss_count=int((old < 0).sum()),
        loss_change=months.delta[old < 0].sum(),
        other_change=months.delta[old >= 0].sum(),
        improved=int(((old < 0) & (new > old)).sum()),
        during=diff[r["trough"]] - diff[r["peak"]],
        altered=len(bridge),
        cb_change=bridge.sum(),
        repo_change=m["repo"] - r["repo"],
    )
    assert abs(m["delta"] - m["gov"] - m["cb_change"] - m["repo_change"]) < 1e-5
    return m, months.reset_index(names="month")


def main():
    rows, _ = inputs()
    days, rates = rate_data()
    ds = [d for d in days if d >= ACCOUNT]
    tests = json.loads((HERE / "tests.json").read_text())["tests"]
    reference = pd.read_csv(C / "balances.csv.gz", float_precision="round_trip").query(
        "book=='all_15_NM'"
    )
    daily = []
    orders = []
    monthly = []
    report = {}
    for mode in ["joint", "solo"]:
        g, b = schedule(ds, rows, rates, None, mode, "base")
        ref = reference["interest_nav" if mode == "joint" else "pure_nav"]
        assert b.day.tolist() == reference.day.tolist()
        err = np.max(np.abs(b.nav.to_numpy() - ref.to_numpy()))
        assert err < 1e-5
        report[mode] = {"reference": dict(metrics(g, b), error=err)}
        daily.append(b.assign(book=mode))
        if len(g):
            orders.append(g.assign(book=mode))
        for key in tests:
            report[mode][key] = {}
            for case in ["base", "double", "late"]:
                name = mode + "_" + key + "_" + case
                f, d = schedule(ds, rows, rates, key, mode, case)
                m, x = compare(f, d, g, b)
                report[mode][key][case] = m
                orders.append(f.assign(book=name))
                daily.append(d.assign(book=name))
                monthly.append(x.assign(book=name))
    for key in tests:
        j = report["joint"][key]
        z = j["base"]
        z["account_pass"] = bool(
            z["delta"] >= 0
            and z["dd"] - report["joint"]["reference"]["dd"] >= 0.005
            and z["loss_change"] > 0
            and report["solo"][key]["base"]["delta"] > 0
            and j["double"]["delta"] > 0
            and j["late"]["delta"] > 0
        )
        z["watch"] = z["account_pass"] and tests[key]["base"]["pass_event"]
        print(key, z)
    table("daily.csv.gz", pd.concat(daily))
    table("orders.csv.gz", pd.concat(orders))
    table("monthly.csv.gz", pd.concat(monthly))
    save("accounts.json", report)


if __name__ == "__main__":
    main()
