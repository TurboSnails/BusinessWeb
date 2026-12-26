"""Reconcile the archived controls and independently mark every portfolio."""

import json

import numpy as np
import pandas as pd

from compare251 import MAIN
from replay251 import DAYS, run
from sources251 import BASE, ETF, HERE, IX, B, C, dump, market, prior, reserve226


def earlier(data):
    old = pd.read_csv(BASE / "short-term-newcb-timing-2026-12-26" / "daily.csv.gz")
    merged = pd.read_csv(C / "daily.csv.gz")
    prior_daily = pd.read_csv(B / "daily.csv.gz")
    arr = reserve226.source()
    arr.sort(key=lambda r: (r["entry"], -r["size"], r["code"], r["leg"] != "N"))
    for r in arr:
        r["uid"] = r["leg"] + r["code"]
    diffs = {}

    def compare(name, nav, bench):
        assert list(bench.index) == [v[0] for v in nav]
        diff = np.max(abs(bench.to_numpy() - [v[-1] for v in nav]))
        assert diff < 1e-5, (name, diff)
        diffs[name] = diff

    for fee in [15, 30]:
        for book in ("N", "NM"):
            _, nav = run(arr, DAYS, book, fee)
            compare(
                f"223_{fee}_{book}",
                nav,
                old.set_index("day")
                .query("book==@tag", local_dict={"tag": f"all_{fee}_{book}"})
                .nav,
            )
        y = merged.query("book==@tag", local_dict={"tag": f"all_{fee}_B"}).set_index(
            "day"
        )
        case = MAIN.replace("-15-", f"-{fee}-")
        compare(f"226_{fee}_NM", data[case]["NM"]["nav"], y.cash + y.cb)
    for variant, case in [
        ("base", MAIN),
        ("strict", MAIN.replace("normal", "strict")),
        ("double", MAIN.replace("-15-", "-30-")),
    ]:
        for b in ("M", "R", "MR"):
            ref = prior_daily.query("book==@b and scenario==@variant").set_index("date")
            compare(f"210_{variant}_{b}", data[case][b]["nav"], ref.equity)
    return diffs


def verify(case, tape, q, result):
    _, _, bp, cap, _ = case.split("-")
    fee = int(bp) / 1e4
    cash = int(cap) * 1e4
    dates = [r[0] for r in tape["nav"]]
    begin = IX[dates[0]]
    flows = np.zeros(len(dates))
    values = flows.copy()
    allocated = flows.copy()
    busy = set()
    pnl = 0.0
    for r in tape["orders"]:
        i = IX[r["entry"]] - begin
        k = r["code"]
        if r["status"] not in ("fill", "miss"):
            continue
        allocated[i] += 100000
        assert (i, k) not in busy
        if r["status"] == "miss":
            busy.add((i, k))
            continue
        j = IX[r["end"]] - begin
        n = r["qty"]
        assert n % 10 == 0 and n * r["cap"] * (1 + fee) <= 100000 < (n + 10) * r[
            "cap"
        ] * (1 + fee)
        paid = r["buy"] * n * (1 + fee)
        sold = r["sell"] * n * (1 - fee)
        assert abs(paid - r["cost"]) < 1e-6 and abs(sold - paid - r["pnl"]) < 1e-6
        assert abs(paid * (ETF[dates[j]] / ETF[dates[i]] - 1) - r["benchmark"]) < 1e-6
        flows[i] -= paid
        flows[j] += sold
        pnl += sold - paid
        c = None
        for t in range(i, j):
            assert (t, k) not in busy
            busy.add((t, k))
            if dates[t] in q[k]:
                c = q[k][dates[t]][1]
            values[t] += n * c
        busy.add((j, k))
    money = cash + flows.cumsum()
    assert (np.r_[cash, money[:-1]] >= allocated - 1e-6).all()
    assert abs(pnl - result["pnl"]) < 1e-5
    actual = np.stack([money, values, money + values], axis=1)
    err = np.max(abs(actual - np.array([r[1:] for r in tape["nav"]])))
    assert err < 1e-5, (case, err)
    return err


def main():
    data = prior.read(HERE / "books.json.gz")
    results = json.loads((HERE / "results.json").read_text())
    refs = earlier(data)
    _, q, *_ = market()
    errs = [
        verify(case, t, q, results[case][k])
        for case, v in data.items()
        for k, t in v.items()
    ]
    z = {"reference": refs, "count": len(errs), "max_diff": max(errs)}
    dump("verified.json", z)
    print(z)


if __name__ == "__main__":
    main()
