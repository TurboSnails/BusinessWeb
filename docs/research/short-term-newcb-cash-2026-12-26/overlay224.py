"""Fixed L-223 convertible bond tickets and separate repo earnings, all outputs in yuan."""

from datetime import date

import numpy as np
import pandas as pd

from cash224 import CB, END, interest, prepare, save, table


def allocate(balance, day):
    step = 100000 if day < "2022-05-16" else 1000
    return int(max(0.0, balance - 100) // step) * step


def metrics(nav, years):
    values = np.r_[1e6, nav.to_numpy()]
    dd = values / np.maximum.accumulate(values) - 1
    return {
        "profit": values[-1] - 1e6,
        "annual": (values[-1] / 1e6) ** (1 / years) - 1,
        "dd": dd.min(),
    }


def simulate(f, orders, calendar):
    f = f.set_index("day")
    years = (
        date.fromisoformat(f.index[-1]) - date.fromisoformat(f.index[0])
    ).days / 365.25
    t = f.copy()
    t["paid"] = orders.groupby("entry").cost.sum().reindex(t.index, fill_value=0.0)
    t["sale"] = (
        orders.assign(receipt=orders.cost + orders.pnl)
        .groupby("end")
        .receipt.sum()
        .reindex(t.index, fill_value=0.0)
    )
    t["free"] = t.cash.shift(1, fill_value=1e6) - t.paid
    assert t.free.min() >= -1e-5 and np.max(np.abs(t.free + t.sale - t.cash)) < 1e-5
    # No assumed use of proceeds from a same-day bond sale. Repo income is not reinvested.
    rows = []
    for i, (d, v) in enumerate(t.free.items()):
        if i + 2 >= len(t):
            rows.append((0, 0, 0, 0, 0, 0))
            continue
        a = calendar[d]
        assert t.index[i + 2] == a["withdraw"] and t.index[i + 1] == a["usable"]
        principal = allocate(v, d)
        r = a["rates"][1]
        close = interest(r, a["span"], principal)
        low = interest(a["rates"][3], a["span"], principal)
        fractional = max(v - 100, 0) * (r / 100000 * a["span"] / 365 - 0.00001)
        rows.append(
            (
                principal,
                close / 100,
                low / 100,
                fractional,
                interest(r, a["span"], allocate(1e6, d)) / 100,
                a["span"],
            )
        )
    t[["principal", "interest", "low", "exact", "pure", "span"]] = rows
    assert t.principal.le(t.free.clip(lower=0)).all()
    for name in ["interest", "low", "exact", "pure"]:
        net = t[name].shift(2, fill_value=0.0).cumsum()
        t[name + "_nav"] = net + (1e6 if name == "pure" else t.nav)
        assert abs(net.iloc[-1] - t[name].sum()) < 1e-6
    stats = {
        k: metrics(t[k], years)
        for k in ["nav", "interest_nav", "low_nav", "exact_nav", "pure_nav"]
    }
    stats.update(
        days=int((t.principal > 0).sum()),
        paid=t.interest.sum(),
        low=t.low.sum(),
        exact=t.exact.sum(),
        rounding=(t.exact - t.interest).sum(),
        pure=t.pure.sum(),
        excess=t.interest_nav.iloc[-1] - t.pure_nav.iloc[-1],
        avg=t.principal.mean(),
        ratio=t.principal.sum() / t.free.iloc[:-2].sum(),
        pure_gap=t.pure.sum() - t.interest.sum(),
        negative=int((t.interest < 0).sum()),
    )
    return stats, t.reset_index()


def main():
    days, blocks, *_ = prepare()
    lookup = {
        r["day"]: dict(r, withdraw=days[i + 2], usable=days[i + 1])
        for i, r in enumerate(blocks)
    }
    daily = pd.read_csv(CB / "daily.csv.gz", float_precision="round_trip")
    orders = pd.read_csv(CB / "orders.csv.gz", float_precision="round_trip")
    out = {}
    frames = []
    for bp in (15, 30, 50):
        key = f"all_{bp}_NM"
        d = daily[daily.book == key]
        t = orders[(orders.book == key) & orders.status.eq("fill")]
        assert len(d) == 1612 and d.day.iloc[-1] == END
        out[str(bp)], z = simulate(d, t, lookup)
        print(bp, out[str(bp)])
        frames.append(z)
    save("overlay.json", out)
    table("balances.csv.gz", pd.concat(frames))


if __name__ == "__main__":
    main()
