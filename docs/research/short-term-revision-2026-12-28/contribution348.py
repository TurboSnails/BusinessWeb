"""Post-hoc attribution by signal day. Leave trades, selection and thresholds unchanged."""

import json
from pathlib import Path

import pandas as pd

P = Path(__file__).resolve().parent


def compare():
    def read(p):
        return pd.read_csv(p / "events.csv.gz", dtype={"code": str, "id": str})

    old = read(P / "original")
    events = read(P)
    orders = pd.read_csv(P / "orders.csv.gz", dtype={"code": str})
    edits = json.loads((P / "changes.json").read_text())
    a = json.loads((P / "original/results.json").read_text())["tests"]
    b = json.loads((P / "results.json").read_text())["tests"]
    stats = {}
    for k in b:
        z = events[events[k]]
        o = orders[orders.rule == k].merge(z, on=["code", "buy"], validate="one_to_one")
        daily = o.groupby("day").pnl.sum()
        g = z.groupby("day").net.agg(["mean", "size"])
        largest = g["size"].idxmax()
        assert len(o) == b[k]["account"]["counts"]["buys"]
        stats[k] = {
            "before": a[k]["net"],
            "after": b[k]["net"],
            "oldDates": a[k]["dates"],
            "dates": b[k]["dates"],
            "peak": largest,
            "peakN": int(g.loc[largest, "size"]),
            "peakNet": g.loc[largest, "mean"],
            "lessPeak": z.loc[z.day != largest, "net"].mean(),
            "top5": daily.nlargest(5).to_dict(),
            "remaining": daily.sum() - daily.nlargest(5).sum(),
            "longWait": int(o.status.eq(2).sum()),
            "longPnL": o.loc[o.status == 2, "pnl"].sum(),
            "lastSale": o.sell.max(),
        }
    for e in edits:
        e["signalBefore"] = e["id"] in set(old.id)
        e["signalAfter"] = e["id"] in set(events.id)
    changes = set(old.id) ^ set(events.id)
    changes.update(
        k
        for k, v in events.set_index("id").kind.items()
        if k in set(old.id) and v != old.set_index("id").kind[k]
    )
    assert changes <= {e["id"] for e in edits}
    out = {"changed": sorted(changes), "edits": edits, "tests": stats}
    (P / "contribution.json").write_text(
        json.dumps(out, indent=2, allow_nan=False) + "\n"
    )
    print("signal changes", sorted(changes))
    for k in ("U", "D", "DV", "UV"):
        print(k, stats[k])


if __name__ == "__main__":
    compare()
