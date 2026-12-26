"""Post-result reconciliation only. No new trading rules."""

import json

import pandas as pd

from run243 import save
from tape243 import BOOKS, HERE


def paired(f, k):
    def mode(c):
        x = f[f.rule == k + c].set_index(["code", "buy"])
        assert x.index.is_unique and (x.qty > 0).all()
        return x.assign(pnl=x.received - x.paid)

    a, b = mode("O"), mode("N")
    z = a.join(b, how="inner", lsuffix="_o", rsuffix="_n")
    assert (z.sell_o == z.sell_n).all()
    size = z[["qty_o", "qty_n"]].min(axis=1)
    same = ((z.pnl_n / z.qty_n - z.pnl_o / z.qty_o) * size).sum()
    both = (z.pnl_n - z.pnl_o).sum()
    miss = -a.loc[~a.index.isin(z.index), "pnl"].sum()
    extra = b.loc[~b.index.isin(z.index), "pnl"].sum()
    total = b.pnl.sum() - a.pnl.sum()
    assert abs(total - both - miss - extra) < 1e-6
    return {
        "shared": len(z),
        "only_open": len(a) - len(z),
        "only_later": len(b) - len(z),
        "same": same,
        "quantity": both - same,
        "miss": miss,
        "extra": extra,
        "total": total,
    }


def reconcile(x):
    daily = x.groupby("day").mean()
    result = {
        "days": len(daily),
        "orders": len(x),
        "day_mean": daily.mean(),
        "slot_mean": x.mean(),
        "fixed": 20000 * x.sum(),
    }
    for name, subset in (
        ("single", x.groupby("day").transform("size") == 1),
        ("multiple", x.groupby("day").transform("size") > 1),
    ):
        t = x[subset]
        result[name] = {
            "days": t.index.nunique(),
            "slots": len(t),
            "fixed": 20000 * t.sum(),
            "slot_mean": t.mean(),
        }
    assert (
        abs(result["single"]["fixed"] + result["multiple"]["fixed"] - result["fixed"])
        < 1e-6
    )
    return result


def main():
    f = pd.read_csv(
        HERE / "fills.csv.gz", dtype={"code": str}, float_precision="round_trip"
    )
    e = pd.read_csv(
        HERE / "events.csv.gz", dtype={"code": str}, float_precision="round_trip"
    )
    books = json.loads((HERE / "results.json").read_text())["accounts"]
    result = {}
    for k in BOOKS:
        g = e[e.book == k].set_index("day")
        p = paired(f, k)
        assert abs(p["total"] - books[k + "N"]["nav"] + books[k + "O"]["nav"]) < 1e-6
        result[k] = {
            "account": p,
            "O": reconcile(g.O_main),
            "N": reconcile(g.N_main),
            "difference": reconcile(g.N_main - g.O_main),
        }
    save("weight.json", result)


if __name__ == "__main__":
    main()
