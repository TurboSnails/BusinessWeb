"""Account P&L by individual trading day, overnight and final gap."""

from datetime import date

import pandas as pd

from events207 import FEE, HERE, data, days, read, write


def main():
    account = read(HERE / "accounts.json.gz")["M1P"]
    ds = days()
    pos = {d: i for i, d in enumerate(ds)}
    _, q, _, _ = data()
    rows = []
    for t in account["orders"]:
        a, b = pos[t["entry"]], pos[t["end"]]
        assert b - a == 5
        prices = q[t["code"]]
        prev = None
        n = t["qty"]
        total = 0
        for i in range(a, b):
            d, e = ds[i], ds[i + 1]
            op, cl, _ = prices.get(d, (prev, prev, None))
            end = prices.get(e, (cl,))[0]
            prev = cl
            intraday = n * (cl - op)
            gap = n * (end - cl)
            fees = FEE * n * ((op if i == a else 0) + (end if i == b - 1 else 0))
            holiday = (date.fromisoformat(e) - date.fromisoformat(d)).days >= 4
            total += intraday + gap - fees
            rows.append(
                {
                    "month": t["month"],
                    "code": t["code"],
                    "day": d,
                    "next_day": e,
                    "index": i - a + 1,
                    "daytime": intraday,
                    "overnight": gap,
                    "fees": fees,
                    "long_gap": gap if holiday else 0.0,
                    "last_gap": gap if i == b - 1 else 0.0,
                    "pnl": intraday + gap - fees,
                }
            )
        assert abs(total - t["pnl"]) < 0.0001
    x = pd.DataFrame(rows)
    x.to_csv(HERE / "path.csv", index=False)
    cols = ["daytime", "overnight", "fees", "long_gap", "last_gap", "pnl"]
    size = pd.read_csv(HERE / "executions.csv")
    large = size[["entry_share", "end_share"]].max(axis=1) > 0.01
    res = {
        "total": x[cols].sum().to_dict(),
        "step": x.groupby("index")[cols].sum().to_dict(orient="index"),
        "holiday2024": x[x.day.eq("2024-09-30")].overnight.sum(),
        "large_pnl": size[large].pnl.sum(),
        "small_pnl": size[~large].pnl.sum(),
    }
    write(HERE / "path.json", res)
    print(res["total"], res["holiday2024"], res["large_pnl"])


if __name__ == "__main__":
    main()
