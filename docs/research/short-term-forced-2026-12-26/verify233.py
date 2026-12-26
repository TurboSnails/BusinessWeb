"""Reconcile opportunity summaries, the one frozen position and PDF annotations."""

import pandas as pd

from run233 import HERE, RULES, write
from source233 import read, sample, source


def frame(name):
    return pd.read_csv(
        HERE / name, dtype={"id": str, "code": str}, float_precision="round_trip"
    )


def main():
    d = read(HERE / "results.json")["tests"]
    p = frame("events.csv.gz")
    t = frame("orders.csv.gz")
    f = frame("curves.csv.gz")
    m = frame("manual.csv")
    v = frame("volume.csv")
    assert m.id.tolist() == [r["id"] for r in sample(source()[0])]
    assert list(v.id) == list(p[p.V].id)
    for name, x in [("documents", m), ("extra", v)]:
        a = read(HERE / (name + ".json.gz"))
        assert len(a) == len(x)
        q = x.merge(pd.DataFrame(a), on=["id", "code", "date"], validate="one_to_one")
        assert (
            len(q) == len(x) and q.chars.min() > 0 and q.sha256.str.len().eq(64).all()
        )
        assert (q.url == "https://static.cninfo.com.cn/" + q.path).all()
    lines = (HERE / "REPLAY.md").read_text().splitlines()
    report = {
        "manual": m.groupby(["group", "direction"])
        .size()
        .unstack(fill_value=0)
        .to_dict("index"),
        "volume": v.direction.value_counts().to_dict(),
        "held": {},
    }
    for k in RULES:
        y = d[k]
        row = (
            next(l for l in lines if l.startswith("|" + k + "|")).strip("|").split("|")
        )
        for i, j, l, key in [(1, 2, 3, y), (7, 9, 10, y["first"])]:
            assert (int(row[i]), int(row[j])) == (key["n"], key["dates"])
            assert abs(float(row[l][:-1]) / 100 - key["net"]) < 1e-11
        for delay, name in enumerate(["account", "late_account"]):
            b = y[name]
            z = t[(t.rule == k) & (t.delay == delay)]
            curve = f[(f.rule == k) & (f.delay == delay)]
            assert not b["end_positions"] and b["counts"]["buys"] == len(z)
            assert abs(z.pnl.sum() - b["net_profit"]) < 1e-6
            assert abs(curve.nav.iloc[-1] - b["nav"]) < 1e-6
            assert abs((curve.nav / curve.nav.cummax() - 1).min() - b["maxdd"]) < 1e-10
        x = p[p[k]].copy()
        held = x[x.status == 2]
        if len(held):
            assert len(held) == 1
            r = held.iloc[0]
            order = t[
                (t.rule == k) & (t.delay == 0) & (t.code == r.code) & (t.buy == r.buy)
            ]
            assert len(order) == 1
            trade = order.iloc[0]
            x.loc[held.index, "net"] = trade.pnl / trade.paid
            report["held"][k] = {
                "code": r.code,
                "buy": r.buy,
                "sell": trade.sell,
                "mark": r.net,
                "sold": trade.pnl / trade.paid,
                "updated": x.groupby("buy").net.mean().mean(),
                "exclude": x[x.code != "002575"].groupby("buy").net.mean().mean(),
            }
    write("verified.json", report)


if __name__ == "__main__":
    main()
