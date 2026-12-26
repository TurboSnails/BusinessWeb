"""Participation is a lower bound on required opening liquidity, not proof of execution."""

from collections import Counter

import numpy as np

from select254 import HERE, market, save

# isort: split
from events209 import read, write


def main():
    _, q, _, _ = market()
    accounts = read(HERE / "accounts.json.gz")
    result = {}
    rows = []
    for k, books in accounts.items():
        vals = []
        pnl = 0.0
        status = Counter()
        for o in books["primary"]["orders"]:
            u = o["code"]
            n = o["qty"]
            a = q[u][o["entry"]][2]
            b = q[u].get(o["end"], [0, 0, None])[2]
            if o["pnl"] <= -o["cost"] + 1e-5:
                b = None
            rec = {
                **o,
                "rule": k,
                "buy_volume": a,
                "sell_volume": b,
                "buy_fraction": n / a,
                "sell_fraction": n / b if b else None,
            }
            rows.append(rec)
            if not b:
                status["unresolved"] += 1
                continue
            x = max(n / a, n / b)
            vals.append(x)
            if x > 0.01:
                status["large"] += 1
                pnl += o["pnl"]
        result[k] = {
            "n": len(vals),
            "unresolved": status["unresolved"],
            "median": float(np.median(vals)) if vals else None,
            "p95": float(np.quantile(vals, 0.95)) if vals else None,
            "max": max(vals, default=None),
            "large": status["large"],
            "pnl": pnl,
        }
    save(HERE / "capacity.csv", rows)
    write(HERE / "capacity.json", result)


if __name__ == "__main__":
    main()
