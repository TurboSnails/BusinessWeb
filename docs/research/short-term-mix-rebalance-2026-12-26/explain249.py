"""Decompose direction and static allocation without estimating a trading rule."""

import csv
import gzip
import json

import numpy as np

from run249 import HERE, RULES, dump


def explain(rows, orders):
    z = [r for r in rows if r["exit"]]
    w = np.array([float(r["choice"] == "SPY") for r in z])
    x = np.array([float(r["stock"]) for r in z])
    y = np.array([float(r["bond"]) for r in z])
    net = np.array([float(r["net"]) for r in z])
    gross = np.array([float(r["gross"]) for r in z])
    d = x - y
    shift = np.array([np.mean((np.roll(w, i) - w.mean()) * d) for i in range(len(z))])
    tilt = (w.mean() - 0.6) * d.mean()
    diff = np.mean(gross - 0.6 * x - 0.4 * y)
    assert len(z) == len(orders) and abs(shift[0] + tilt - diff) < 1e-12
    # A_net and B_net identify both same-cost asset returns, including distributions.
    opposite = np.array([float(r["B_net"]) for r in z])
    large = [o for o in orders if o["max_share"] > 0.01]
    return {
        "fills": len(z),
        "stock_share": w.mean(),
        "stock_avg": x.mean(),
        "bond_avg": y.mean(),
        "tilt": tilt,
        "timing": shift[0],
        "total": diff,
        "rank": int((shift > shift[0] + 1e-14).sum()) + 1,
        "quantiles": np.quantile(shift[1:], [0.05, 0.5, 0.95]).tolist(),
        "vs_spy": float(np.mean(net - np.where(w == 1, net, opposite))),
        "vs_ief": float(np.mean(net - np.where(w == 1, opposite, net))),
        "large": len(large),
        "large_pnl": sum(o["pnl"] for o in large),
        "peak": max(orders, key=lambda o: o["max_share"]),
    }


def main():
    with (HERE / "trades.csv").open() as stream:
        z = [r for r in csv.DictReader(stream) if r["offset"] == r["delay"] == "0"]
    books = json.loads(gzip.decompress((HERE / "books.json.gz").read_bytes()))
    data = {
        k: explain([x for x in z if x["rule"] == k], books[k]["main"]["orders"])
        for k in RULES
    }
    dump("explain.json", data)
    for k, r in data.items():
        print(
            k,
            r["fills"],
            r["rank"],
            *(
                round(10000 * r[j], 2)
                for j in ["stock_share", "tilt", "timing", "total", "vs_ief", "vs_spy"]
            ),
        )


if __name__ == "__main__":
    main()
