"""Counterfactual sell fills near the lower limit. Keeps every original buy."""

import numpy as np

from data206 import CODES, HERE, B, daily, md, read, tr, write
from stats206 import events


def main():
    ds, px, div = daily()
    data = events()
    orders = read(HERE / "orders.json.gz")
    changes = []
    pnl = 0
    delayed = 0
    end = 0
    with np.load(md.TAPE) as z:
        tapes = {k: z[k][:, :10].tolist() for k in CODES}
        refs = {k: tr.limits(k, ds, px[k], div[k]) for k in CODES}
        for r in data[data.chosen & data.trigger].itertuples():
            k = r.asset
            i = ds.index(r.date)
            assert i > end
            t = orders[r.date][k]["base"]
            left = t["lots"]
            value = -t["paid"] - t["fee"]
            sold = []
            for j in range(i, len(ds)):
                if not left:
                    break
                d = ds[j]
                if j > i and d in div[k]:
                    value += left * 10 * div[k][d][0]
                if d in ("2016-01-04", "2016-01-07"):
                    continue
                n, x, f = tr.execute(
                    tapes[k][j], left, False, None, refs[k][j], 1000, 3, False
                )
                left -= n
                value += x - f
                end = j
                if n:
                    sold.append([d, n, x, f])
            assert left == 0
            delayed += int(end > i)
            if value != round(t["net"] * B):
                changes.append(
                    {
                        "date": r.date,
                        "asset": k,
                        "base": round(t["net"] * B) / 100,
                        "pnl": value / 100,
                        "sales": sold,
                    }
                )
            pnl += value
    result = {"pnl": pnl / 100, "delayed": delayed, "changes": changes}
    write(HERE / "queue.json", result)
    print(result)


if __name__ == "__main__":
    main()
