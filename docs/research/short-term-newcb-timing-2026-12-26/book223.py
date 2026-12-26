"""Funding audit of the archived N (new issues) and M (month-end) opportunities."""

import gzip
import json
import math
from collections import defaultdict
from datetime import date
from pathlib import Path

import numpy as np
import pandas as pd

ROOT = Path(__file__).resolve().parent
N = ROOT.parent / "short-term-newcb-audit-2026-12-25"
M = ROOT.parent / "short-term-cb-index-2026-12-25"
OLD = ROOT.parent / "short-term-newcb-2026-12-25"
ETF = ROOT.parent / "short-term-cb-book-2026-12-25" / "511380.csv"


def read(path):
    return json.loads(gzip.decompress(path.read_bytes()))


def write(name, data):
    (ROOT / name).write_text(
        json.dumps(
            data,
            ensure_ascii=False,
            indent=2,
            allow_nan=False,
            default=lambda x: x.item(),
        )
        + "\n"
    )


def table(name, frame):
    if name.endswith(".gz"):
        (ROOT / name).write_bytes(
            gzip.compress(frame.to_csv(index=False).encode(), mtime=0)
        )
    else:
        frame.to_csv(ROOT / name, index=False)


def inputs():
    rows = [dict(x, leg="N") for x in read(N / "trades.json.gz")]
    assert len(rows) == 935
    orders = read(M / "orders.json.gz")["M1P"]
    for r in (
        pd.read_csv(M / "events.csv", dtype={"code": str}, float_precision="round_trip")
        .query("rule=='M1P'")
        .itertuples()
    ):
        t = orders[r.roll]["trades"][r.code]
        assert r.entry == t["entry"] and r.status == t["status"]
        rows.append(dict(t, leg="M", size=r.size, code=r.code))
    assert len(rows) == 1497 and len({(r["code"], r["leg"]) for r in rows}) == 1497
    fund = pd.read_csv(ETF).set_index("date").open.to_dict()
    return rows, fund


def run(days, rows, policy, bp, etf):
    """Allocate tickets with yesterday's cash and positions, then replay fills."""
    index = {d: i for i, d in enumerate(days)}
    pending = defaultdict(list)
    for x in rows:
        if x["leg"] in policy and x["entry"] in index:
            pending[x["entry"]].append(x)
    fee = bp / 10000
    marks = np.zeros(len(days))
    sales = np.zeros(len(days))
    orders = []
    busy = {}
    cash = 1e6
    nav = []
    for i, d in enumerate(days):
        assigned = set()
        slots = math.floor(cash / 1e5)
        for x in sorted(
            pending[d], key=lambda t: (-t["size"], t["code"], policy.index(t["leg"]))
        ):
            k = x["code"]
            r = {"leg": x["leg"], "code": k, "entry": d, "size": x["size"]}
            orders.append(r)
            if k not in assigned and busy.get(k, -1) >= i:
                r.update(status="handoff" if busy[k] == i else "held")
                continue
            if k in assigned:
                r.update(status="same_open")
                continue
            if not slots:
                r.update(status="cash")
                continue
            assigned.add(k)
            slots -= 1
            if "buy" not in x:
                r.update(status="no_fill")
                continue
            j = index[x["end"]]
            qty = 10 * math.floor(10000 / (x["cap"] * (1 + fee)))
            cost = qty * x["buy"] * (1 + fee)
            sale = qty * x["sell"] * (1 - fee)
            assert 0 < cost <= 100000 and x["buy"] <= x["cap"] and sale > 0
            assert j - i == len(x["marks"]) and j > i
            busy[k] = j
            sales[j] += sale
            marks[i:j] += qty * np.array(x["marks"])
            cash -= cost
            assert cash >= -1e-6
            span = (date.fromisoformat(x["end"]) - date.fromisoformat(d)).days
            r.update(
                status="fill",
                end=x["end"],
                qty=qty,
                buy=x["buy"],
                sell=x["sell"],
                cap=x["cap"],
                cost=cost,
                pnl=sale - cost,
                carry=cost * 0.02 * span / 365,
                benchmark=cost * (etf[x["end"]] / etf[d] - 1) if etf else 0.0,
            )
        cash += sales[i]
        nav.append([d, cash, marks[i], cash + marks[i]])
    pos = pd.DataFrame(orders)
    daily = pd.DataFrame(nav, columns=["day", "cash", "value", "nav"])
    assert marks[-1] == 0 and abs(pos.pnl.sum() + 1e6 - cash) < 1e-5
    return pos, daily


def replicate(rows):
    n = read(N / "book.json.gz")["all"]["15"]
    m = read(M / "accounts.json.gz")["M1P"]
    out = {}
    for key, record, field in [("N", n, "path"), ("M", m, "daily")]:
        ref = record[field]
        f, d = run([v[0] for v in ref], rows, key, 15, None)
        actual = f.query("status=='fill'")
        expected = pd.DataFrame(record["orders"])
        for col in ["entry", "end", "code", "qty"]:
            assert expected[col].tolist() == actual[col].tolist()
        err = np.abs(d.iloc[:, 1:].to_numpy() - np.array([v[1:] for v in ref])).max()
        assert (
            err < 1e-6
            and np.max(np.abs(actual.pnl.to_numpy() - expected.pnl.to_numpy())) < 1e-6
        )
        out[key] = {
            "n": len(actual),
            "profit": actual.pnl.sum(),
            "days": len(ref),
            "max_error": err,
        }
    return out


def summarize(t, d):
    fills = t[t.status == "fill"]
    eq = d.nav
    dd = eq / eq.cummax() - 1
    end = dd.idxmin()
    start = eq.loc[:end].idxmax()
    years = (
        date.fromisoformat(d.day.iloc[-1]) - date.fromisoformat(d.day.iloc[0])
    ).days / 365.25
    months = eq.groupby(d.day.str[:7]).last()
    prior = months.shift(24)
    prior.iloc[23] = 1e6
    change = months / prior - 1
    worst = change.idxmin()
    entry_pnl = fills.groupby(fills.entry.str[:7]).pnl.sum()
    bond = fills.groupby("code").pnl.sum()
    year_pnl = eq.diff().fillna(eq.iloc[0] - 1e6).groupby(d.day.str[:4]).sum()
    return {
        "trades": len(fills),
        "profit": fills.pnl.sum(),
        "after": (fills.pnl - fills.carry).sum(),
        "cagr": (eq.iloc[-1] / 1e6) ** (1 / years) - 1,
        "drawdown": dd.min(),
        "peak": d.day[start],
        "trough": d.day[end],
        "avg": (d.value / eq).mean(),
        "max_weight": (d.value / eq).max(),
        "worst24": change.min(),
        "window": [months.index[months.index.get_loc(worst) - 23], worst],
        "annual": year_pnl.to_dict(),
        "benchmark": fills.benchmark.sum(),
        "excess": (fills.pnl - fills.benchmark).sum(),
        "trim_month": entry_pnl.sort_values().iloc[:-5].sum(),
        "trim_code": bond.sort_values().iloc[:-10].sum(),
        "top5": entry_pnl.nlargest(5).to_dict(),
        "by_leg": fills.groupby("leg").pnl.sum().to_dict(),
        "counts": t.status.value_counts().to_dict(),
    }


def main():
    rows, etf = inputs()
    out = {"original": replicate(rows)}
    orders = []
    navs = []
    for label, start in [("all", "2020-04-07"), ("recent", "2024-01-01")]:
        ds = [d for d in etf if d >= start]
        assert ds == sorted(ds) and ds[-1] == "2026-11-27"
        for bp in [15, 30, 50]:
            for policy in ["N", "M", "NM", "MN"]:
                key = f"{label}_{bp}_{policy}"
                t, d = run(ds, rows, policy, bp, etf)
                out[key] = summarize(t, d)
                orders.append(t.assign(book=key))
                navs.append(d.assign(book=key))
                print(
                    key,
                    len(t),
                    out[key]["trades"],
                    round(out[key]["profit"]),
                    round(100 * out[key]["cagr"], 2),
                )
    table("orders.csv.gz", pd.concat(orders))
    table("daily.csv.gz", pd.concat(navs))
    write("books.json", out)


if __name__ == "__main__":
    main()
