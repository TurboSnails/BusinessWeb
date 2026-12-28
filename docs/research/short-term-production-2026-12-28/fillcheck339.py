"""Rebuild the live position intervals without reusing the budget or sorting loop."""

import json
from pathlib import Path

import pandas as pd

HERE = Path(__file__).resolve().parent


def main():
    fills = pd.read_csv(HERE / "fills.csv.gz", dtype={"code": str})
    e = pd.read_csv(HERE / "events.csv.gz")
    book = pd.read_csv(HERE / "orders.csv.gz", dtype={"code": str})
    tests = json.loads((HERE / "results.json").read_text())["tests"]
    out = {}
    for k, f in fills.groupby("rule"):
        d = f.merge(e[["id", "status", "day"]], on="id", validate="one_to_one")
        trades = book[book.rule == k]
        assert len(trades) == sum(d.reason == "buys")
        held = trades.groupby("code")
        occupied = []
        for r in d.itertuples():
            other = held.get_group(r.code) if r.code in held.groups else trades.iloc[:0]
            occupied.append(bool(((other.buy < r.buy) & (other.sell >= r.buy)).any()))
        d["occupied"] = occupied
        assert (d.reason.eq("unfilled") == (d.occupied | d.status.eq(1))).all()
        d.loc[d.occupied, "reason"] = "occupied"
        d.loc[d.reason == "unfilled", "reason"] = "cannot"
        groups = {}
        for name, g in d.groupby("reason"):
            groups[name] = {"n": len(g), "mean": g.net.mean(), "sum": g.net.sum()}
        assert abs(trades.pnl.sum() - tests[k]["account"]["net_profit"]) < 1e-6
        out[k] = {
            "groups": groups,
            "best": trades.pnl.max(),
            "withoutBest": trades.pnl.sum() - trades.pnl.max(),
            "ordered": trades.paid.sum(),
            "matchedMean": e[e[k]]
            .dropna(subset=["style", "industry", "tape"])
            .net.mean(),
        }
        print(k, groups, round(out[k]["withoutBest"]))
    (HERE / "fillcheck.json").write_text(
        json.dumps(out, indent=2, allow_nan=False) + "\n"
    )


if __name__ == "__main__":
    main()
