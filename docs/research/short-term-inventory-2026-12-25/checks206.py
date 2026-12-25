"""Post-hoc quantity attribution and an inventory-only counterfactual."""

import numpy as np
import pandas as pd

from data206 import CODES, HERE, MORNING, daily, md, read, tr, write
from execution206 import event
from stats206 import events


def main():
    df = events()
    chosen = df[df.trigger & df.chosen].set_index("date")
    ds, px, div = daily()
    orders = read(HERE / "orders.json.gz")
    detail = []
    with np.load(MORNING) as windows, np.load(md.TAPE) as tape:
        for k in CODES:
            pm = tape[k].tolist()
            refs = tr.limits(k, ds, px[k], div[k])
            for i, am in zip(windows["dates"].tolist(), windows[k].tolist()):
                d = ds[i]
                if d not in chosen.index or chosen.at[d, "asset"] != k:
                    continue
                assert d not in ["2016-01-07", "2016-01-04"]
                t = orders[d][k]["base"]
                unconstrained = event(k, i, ds, am, pm, refs, div[k], 10**6, "base")
                target = t["target"]
                capped = min(t["inventory"], target)
                available = tr.execute(
                    am[1:11], capped, True, 10**8, refs[i], tr.guard(k, d), 3, False
                )[0]
                assert 0 < t["lots"] <= available <= capped <= target
                unit = t["gross"] / t["lots"]
                detail.append(
                    {
                        "date": d,
                        "asset": k,
                        "target": target,
                        "inventory": t["inventory"],
                        "capped": capped,
                        "volume": available,
                        "lots": t["lots"],
                        "budget_gross": target * unit,
                        "inventory_gross": capped * unit,
                        "volume_gross": available * unit,
                        "actual_gross": t["gross"],
                        "actual_net": t["net"],
                        "no_inventory_limit_net": unconstrained["net"],
                        "lost_size": (target - t["lots"]) * unit,
                        "lost_price": (available - t["lots"]) * unit,
                        "extra_if_unlimited": unconstrained["net"] - t["net"],
                    }
                )
    q = pd.DataFrame(detail).sort_values("date")
    assert len(q) == len(chosen)
    q.to_csv(HERE / "quantity.csv", index=False)
    stats = {
        "mean": q.mean(numeric_only=True).to_dict(),
        "volume_hits": int((q.volume < q.capped).sum()),
        "price_hits": int((q.lots < q.volume).sum()),
        "inventory_hits": int((q.capped < q.target).sum()),
    }
    write(HERE / "checks.json", stats)
    print(stats)
    print(q.nlargest(4, "lost_price").to_string(index=False))


if __name__ == "__main__":
    main()
