"""Verify stock outcomes with scalar daily exits, then compare the same dates to ETFs."""

import gzip
import json
import sys
from collections import Counter

import numpy as np
import pandas as pd

from rebalance221 import HERE, RULES, Market, save
from stats221 import table

EXP = HERE.parent / "short-term-expiry-2026-12-25"
sys.path.insert(0, str(EXP))
import expiry_l169 as etf


def scalar(m, j, i):
    if not m.buy[i, j]:
        return 0.0, 0.0, 0.0, 1
    start = m.o[i, j]
    for sell in range(i + 5, i + 26):
        if m.next_sell[sell, j] == sell:
            price = m.o[sell, j]
            rate = m.rs[sell]
            slip = m.slip[sell, j]
            status = 0
            break
    else:
        price = m.close_ff[i + 25, j]
        rate = slip = 0.0
        status = 2

    def value(w):
        paid = start * (1 + m.rb[i] + w * m.slip[i, j])
        received = price * (1 - rate - w * slip)
        return (received - paid) / paid

    return price / start - 1, value(1), value(2), status


def verify(m, legs):
    assert m.days[-1] < pd.Timestamp("2023-11-01")
    outcomes = []
    dates = {d: i for i, d in enumerate(m.days.strftime("%F"))}
    for r in legs.itertuples():
        i = dates[r.entry]
        j = m.codes.get_loc(r.code)
        assert i == r.t + 1 and r.j == j and m.pool[i - 1, j] and dates[r.exit] == i + 5
        g, n, s, st = scalar(m, j, i)
        gl, l, _, ls = scalar(m, j, i + 1)
        assert r.status == st and r.late_status == ls
        outcomes.append(
            [r.gross - g, r.net - n, r.stress - s, r.late_gross - gl, r.late - l]
        )
    error = np.abs(outcomes).max()
    assert error < 1e-12
    return {"legs": len(legs), "max_error": error}


def passive():
    raw = json.loads(gzip.decompress(etf.RAW.read_bytes()))
    days = sorted(
        d for d, *_ in raw["kline"]["510300_fqt0"] if "2015-05" <= d < "2023-10"
    )
    assert days == sorted(
        d for d, *_ in raw["kline"]["510500_fqt0"] if "2015-05" <= d < "2023-10"
    )
    batches = pd.read_csv(HERE / "batches.csv")
    rows = []
    for fund in etf.FUNDS:
        bars = etf.prices(raw, fund, days)
        for row in batches[batches.rule.str.startswith(fund[-3:])].itertuples():
            if row.entry < days[0]:
                continue
            start, end = days.index(row.entry), days.index(row.exit)
            assert end - start == 5
            t = etf.order(bars, start, end, "op", etf.FEE)
            assert t is not None and t["status"] == "filled" and t["end"] == end
            rows.append(
                {
                    "rule": row.rule,
                    "entry": row.entry,
                    "exit": row.exit,
                    "code": fund,
                    "buy": t["buy"],
                    "sell": t["sell"],
                    "units": t["units"],
                    "dividend": t["dividend"],
                    "target": row.net,
                    "fund": t["net"],
                    "diff": row.net - t["net"],
                }
            )
    y = pd.DataFrame(rows)
    y.to_csv(HERE / "fund.csv", index=False)
    return {
        k: {
            "n": len(x),
            "target": x.target.mean(),
            "fund": x.fund.mean(),
            "delta": x["diff"].mean(),
            "wins": int((x["diff"] > 0).sum()),
        }
        for k, x in y.groupby("rule")
    }


def check(k, book, x):
    f = pd.DataFrame(
        book["trades"],
        columns=["entry", "sell", "code", "qty", "paid", "proceeds", "delay"],
    )
    a = f.merge(x, on=["entry", "code"], validate="1:1")
    assert len(a) == len(f) and (a.status != 1).all()
    pnl = a.proceeds - a.paid
    by_date = pnl.groupby(a.entry).sum()
    assert abs(pnl.sum() + 1e6 - book["summary"]["nav"]) < 0.01
    t = a[a.status == 2].copy()
    t["sold_net"] = t.proceeds / t.paid - 1
    r = x.groupby("announced").mean(numeric_only=True).mean()
    return {
        "rule": k,
        "profit": pnl.sum(),
        "top2": by_date.nlargest(2).to_dict(),
        "trim": by_date.sort_values().iloc[:-2].sum(),
        "skipped": dict(Counter(z[2] for z in book["skips"])),
        "valuation": t[
            ["entry", "code", "sell", "delay", "paid", "proceeds", "net", "sold_net"]
        ].to_dict("records"),
        "A_component": r.A_gross,
        "selection": r.gross - r.A_gross,
        "cost": r.net - r.gross,
        "delayed": int((a.delay > 0).sum()),
    }


def main():
    f = table("events")
    books = json.loads(gzip.decompress((HERE / "books.json.gz").read_bytes()))
    audit = {
        "etf": passive(),
        "portfolio": {k: check(k, books[k], f[f.rule == k]) for k in RULES},
    }
    print(audit, flush=True)
    audit["replay"] = verify(Market(), table("legs"))
    print(audit["replay"])
    save("audit.json", audit)


if __name__ == "__main__":
    main()
