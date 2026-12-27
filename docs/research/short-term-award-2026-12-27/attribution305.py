"""Reconcile the two positive event means to the orders that were actually simulated."""

import json

import pandas as pd

from titles305 import HERE


def run():
    e = pd.read_csv(HERE / "events.csv.gz", dtype={"code": str, "id": str})
    o = pd.read_csv(HERE / "orders.csv.gz", dtype={"code": str})
    tests = json.loads((HERE / "results.json").read_text())["tests"]
    out = {}
    detail = []
    for k in ("GC", "GH"):
        a = o[o.rule == k]
        z = e[e[k]].merge(
            a[["code", "buy", "sell", "paid", "pnl"]],
            how="left",
            on=["code", "buy"],
            validate="one_to_one",
        )
        assert len(z) == tests[k]["matched"] == tests[k]["account"]["counts"]["orders"]
        z["rule"] = k
        z["overlap"] = [
            bool(((a.code == r.code) & (a.buy < r.buy) & (a.sell >= r.buy)).any())
            for r in z.itertuples()
        ]
        z["why"] = "filled"
        z.loc[z.pnl.isna(), "why"] = "limit"
        z.loc[z.status.eq(1), "why"] = "unavailable"
        z.loc[z.overlap, "why"] = "held"
        count = z.why.value_counts().to_dict()
        log = tests[k]["account"]["counts"]
        assert (
            count.get("limit", 0) == log.get("above_limit", 0)
            and count.get("held", 0) + count.get("unavailable", 0) == log["unfilled"]
        )
        assert z.why.eq("filled").equals(z.pnl.notna())
        z["kept"] = z.net.where(z.pnl.notna(), 0.0)
        z["actual"] = (z.pnl / z.paid).fillna(0.0)
        d = z.groupby("day")[["net", "kept", "actual"]].mean()
        top = z.loc[z.net.idxmax()]
        lead = z[z.code == top.code]
        rest = z[z.code != top.code]
        out[k] = {
            "count": count,
            "event": z.net.mean(),
            "daily": d.mean().to_dict(),
            "eventKept": z.kept.mean(),
            "best": d.net.idxmax(),
            "withoutBest": d.net.drop(d.net.idxmax()).mean(),
            "topCode": top.code,
            "topN": len(lead),
            "topProfit": lead.pnl.sum(),
            "otherProfit": rest.pnl.sum(),
            "others": rest.groupby("day").net.mean().mean(),
            "account": z.pnl.sum(),
            "paidReturn": z.pnl.sum() / z.paid.sum(),
        }
        detail.append(
            z[
                [
                    "rule",
                    "code",
                    "id",
                    "day",
                    "buy",
                    "sell",
                    "why",
                    "net",
                    "kept",
                    "actual",
                    "paid",
                    "pnl",
                ]
            ]
        )
    out["shared"] = len(set(detail[0].id) & set(detail[1].id))
    pd.concat(detail).to_csv(HERE / "attribution.csv", index=False)
    (HERE / "attribution.json").write_text(
        json.dumps(out, indent=2, allow_nan=False) + "\n"
    )


if __name__ == "__main__":
    run()
