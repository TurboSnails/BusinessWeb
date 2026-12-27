"""Measure same-minute printed quantities. Keep every original order and P&L."""

import json

import numpy as np
import pandas as pd
from data337 import HERE, load


def paired(a, b, short):
    assert a.index.equals(b.index)
    assert len(a) == 60 and a.index.minute.tolist() == list(range(60))
    for z in [a, b]:
        assert (z.buy <= z.volume + 1e-10).all() and (z.buy >= 0).all()
    both = np.minimum(a.volume, b.volume)
    sell = a.volume - a.buy if short else a.buy
    buy = b.buy if short else b.volume - b.buy
    matched = np.minimum(sell, buy)
    return {
        "total5": both.iloc[:5].sum(),
        "total60": both.sum(),
        "side5": matched.iloc[:5].sum(),
        "side60": matched.sum(),
    }


def main():
    m = pd.read_csv(HERE / "minutes.csv.gz", parse_dates=["time"])
    assert not m.duplicated(["coin", "kind", "time"]).any()
    w = {
        (coin, k, str(t.date())): z.set_index("time").sort_index()
        for (coin, k, t), z in m.groupby(["coin", "kind", m.time.dt.normalize()])
    }
    summary = {}
    for kind in ["perp", "delivery"]:
        bars = load(kind)
        bars = bars[bars.t.dt.hour == 17].set_index(["coin", "t"])
        for (c, k, day), z in w.items():
            if k != kind:
                continue
            v = bars.loc[c, pd.Timestamp(day + " 17:00")]
            assert z.expiry.eq(v.expiry).all()
            for field in ["volume", "amount"]:
                assert np.isclose(
                    v[field], z[field].iloc[:5].sum(), atol=1e-5, rtol=1e-8
                ), (day, c, k, field, v[field], z[field].iloc[:5].sum())
    orders = pd.read_csv(HERE / "orders.csv.gz")
    data = []
    for r in orders[orders["mode"] == "normal"].itertuples():
        c = r.rule[:3]
        assert r.exitHour == 17
        out = {"rule": r.rule, "day": r.day, "exit": r.exit, "qty": r.qty, "pnl": r.pnl}
        for name, day in [("open", r.day), ("close", r.exit)]:
            both = paired(
                w[c, "delivery", day],
                w[c, "perp", day],
                (r.rule[-1] == "Q") == (name == "open"),
            )
            out.update({name + k: v for k, v in both.items()})
        for k in both:
            out[k] = min(out["open" + k], out["close" + k]) / r.qty
        data.append(out)
    table = pd.DataFrame(data)
    table.to_csv(HERE / "capacity.csv", index=False)
    for k, b in table.groupby("rule"):
        summary[k] = {}
        for f in ["total5", "side5", "total60", "side60"]:
            summary[k][f] = {}
            for scale in (1, 100):
                ok = b[f] >= scale - 1e-9
                summary[k][f][str(scale)] = {
                    "fit": int(ok.sum()),
                    "failPnl": b.loc[~ok, "pnl"].sum(),
                }
        print(
            k,
            len(b),
            [
                (q["1"]["fit"], q["100"]["fit"], round(q["1"]["failPnl"], 2))
                for q in summary[k].values()
            ],
        )
    (HERE / "capacity.json").write_text(json.dumps(summary, indent=2) + "\n")


if __name__ == "__main__":
    main()
