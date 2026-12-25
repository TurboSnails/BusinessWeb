"""Attribute open risk left after the attempted same-day exit at a closing mark."""

import pandas as pd

from data206 import HERE, B, daily, read, tr, write
from stats206 import events


def curve(t, i, k, ds, px):
    remaining = t["lots"]
    pnl = -t["paid"] - t["fee"]
    exits = {j: (n, a, f) for j, n, a, f in t["sales"]}
    distributions = {j: v for j, _, v in t["dist"]}
    path = []
    mark = 0
    for j in range(i, t["end"] + 1):
        d = ds[j]
        n, a, f = exits.get(j, (0, 0, 0))
        pnl += a - f + distributions.get(j, 0)
        remaining -= n
        if d in px[k]:
            mark = px[k][d][1]
        assert remaining == 0 or mark > 0
        path.append(
            {
                "date": d,
                "sold": n,
                "held": remaining,
                "mark": mark,
                "pnl": (pnl + remaining * mark * 10) / 100,
            }
        )
    assert remaining == 0 and pnl == round(t["net"] * B)
    return path


def main():
    ds, px, _ = daily()
    pos = {d: i for i, d in enumerate(ds)}
    orders = read(HERE / "orders.json.gz")
    out = {}
    data = events()
    for mode in tr.MODES:
        rows = []
        delayed = []
        for r in data.itertuples():
            t = orders[r.date][r.asset][mode]
            path = curve(t, pos[r.date], r.asset, ds, px)
            mark = path[0]["pnl"] * 100 / B
            if len(path) > 1 and r.chosen and r.trigger:
                delayed.append({"asset": r.asset, "path": path})
            rows.append(
                {
                    "date": r.date,
                    "chosen": r.chosen,
                    "trigger": r.trigger,
                    "mark": mark,
                    "net": t["net"],
                    "later": t["net"] - mark,
                }
            )
        df = pd.DataFrame(rows)
        a = df[df.chosen & df.trigger].set_index("date")[["mark", "net", "later"]]
        peers = df[~df.chosen].groupby("date")[["mark", "net", "later"]].mean()
        b = df[df.chosen & ~df.trigger][["mark", "net", "later"]]
        out[mode] = {
            "delayed": delayed,
            "own": a.mean().to_dict(),
            "A": (a - peers).mean().to_dict(),
            "B": (a.mean() - b.mean()).to_dict(),
            "dollars": (a.sum() * B / 100).to_dict(),
            "positive": int((a.mark > 0).sum()),
        }
        print(mode, len(delayed), out[mode]["dollars"], out[mode]["A"])
    write(HERE / "delay.json", out)


if __name__ == "__main__":
    main()
