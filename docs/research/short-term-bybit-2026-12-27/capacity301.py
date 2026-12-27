"""Sequential paired participation cap stress. Leave missed entries unfilled."""

import json

import numpy as np
import pandas as pd

from fetch301 import HERE


def batch(windows, limit, scale, buy):
    left = limit
    cash = 0.0
    last = None
    for r in windows.itertuples():
        if left == 0:
            break
        if not np.isfinite(r.spot + r.perp + r.volS + r.volP):
            continue
        units = min(left, int(min(r.volS, r.volP) * scale / 100))
        q = units / scale
        if min(r.spot, r.perp) * q < 5:
            continue
        left -= units
        cash += q * (
            (r.perp - r.spot) * (1 if buy else -1) - 0.00115 * r.spot - 0.0007 * r.perp
        )
        last = int(r.offset)
    return limit - left, cash, last


def run():
    book = pd.read_csv(HERE / "audit.csv")
    data = pd.read_csv(HERE / "windows.csv.gz")
    specs = json.loads((HERE / "specs.json").read_text())
    result = {}
    orders = []
    for c in ["BTC", "ETH"]:
        scale = round(1 / float(specs[c + "linear"]["lot"]["qtyStep"]))
        for r in book[book.coin == c].itertuples():
            z = data[(data.coin == c) & (data.date == r.date)]
            a = z[z.side == "buy"]
            b = z[z.side == "sell"]
            assert a.offset.tolist() == list(range(12)) and b.offset.tolist() == list(
                range(84)
            )
            target = round(r.quantity * 1000) // (1000 // scale)
            bought, cash, i = batch(a, target, scale, True)
            sold, closing, j = batch(b, bought, scale, False)
            pnl = (
                cash + closing + (bought / scale) * r.unitFunding
                if bought == sold
                else None
            )
            orders.append(
                {
                    "coin": c,
                    "date": r.date,
                    "exit": r.exit,
                    "original": r.quantity,
                    "target": target / scale,
                    "entry": bought / scale,
                    "exitQty": sold / scale,
                    "lastBuy": i,
                    "lastSell": j,
                    "pnl": pnl,
                    "volumeShare": r.share,
                    "baseline": r.pnl,
                }
            )
        df = pd.DataFrame(orders)
        summary = {}
        for label, year in [("all", "2021"), ("since23", "2023"), ("since25", "2025")]:
            g = df[(df.coin == c) & (df.date >= year)]
            summary[label] = {
                "orders": len(g),
                "completed": int(sum(g.entry == g.target)),
                "partial": int(sum((g.entry > 0) & (g.entry < g.target))),
                "skipped": int(sum(g.entry == 0)),
                "fill": g.entry.sum() / g.target.sum(),
                "meanFill": (g.entry / g.target).mean(),
                "extra": int(sum(g.lastSell >= 12)),
                "sold": bool((g.entry == g.exitQty).all()),
                "net": g.pnl.sum() if g.pnl.notna().all() else None,
                "baseline": g.baseline.sum(),
                "tailExit": int(g.lastSell.max()) if g.lastSell.notna().any() else None,
            }
        result[c] = summary
    (HERE / "capacity.json").write_text(
        json.dumps(result, allow_nan=False, indent=2) + "\n"
    )
    pd.DataFrame(orders).to_csv(HERE / "capacity.csv", index=False)
    print(result)


if __name__ == "__main__":
    run()
