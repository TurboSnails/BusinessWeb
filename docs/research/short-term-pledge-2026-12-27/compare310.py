"""After-the-fact audit of already selected peers. No changes to entries."""

import json

import numpy as np
import pandas as pd

from study310 import HERE, base, csv, lib


def read(name):
    return pd.read_csv(
        HERE / (name + ".csv.gz"), dtype={"code": str, "id": str, "peer": str}
    )


def compare(x, cal):
    y = x.groupby("day")[["net", "peerNet", "ret20", "peer20"]].mean()
    d = y.net - y.peerNet
    return dict(
        n=len(x),
        days=len(y),
        **y.mean().to_dict(),
        diff=d.mean(),
        t=base.boot(d, pd.Series(1.0, index=d.index), cal, 10)["t_hac"],
    )


def main():
    assert lib.CUT <= pd.Timestamp("2023-11-01")
    a = pd.read_parquet(
        base.store.market_dir("cn") / "prices.parquet",
        columns=["date", "code", "close_adj"],
        filters=[("date", ">=", pd.Timestamp("2008-01-01")), ("date", "<", lib.CUT)],
    )
    close = a.pivot(index="date", columns="code", values="close_adj").sort_index()
    del a
    cal = close.index

    def ret(x, name):
        i = cal.get_indexer(x.day)
        j = close.columns.get_indexer(x[name])
        assert i.min() >= 20 and j.min() >= 0
        v = close.to_numpy()
        return v[i, j] / v[i - 20, j] - 1

    e = read("events")
    e = e[e.BD | e.RD].copy()
    e["day"] = pd.to_datetime(e.day)
    np.testing.assert_allclose(e.ret20, ret(e, "code"), atol=1e-12)
    pairs = (
        read("peers")
        .rename(columns={"net": "peerNet"})
        .merge(
            e[["day", "code", "id", "kind", "net", "ret20"]],
            on="id",
            validate="many_to_one",
        )
    )
    pairs["peer20"] = ret(pairs, "peer")
    assert pairs.peer20.notna().all()
    csv(pairs, "pairCheck")
    orders = read("orders")
    out = {}
    for k in ["BD", "RD"]:
        x = e[e[k]]
        p = pairs[pairs.kind == k[0]]
        q = p[p.peer20 <= -0.10]
        y = x.join(q.groupby("id")[["peer20", "peerNet"]].mean(), on="id").dropna(
            subset=["peerNet"]
        )
        b = orders[orders.rule == k]
        f = y.merge(
            b[["buy", "code", "paid"]], on=["buy", "code"], validate="one_to_one"
        )
        out[k] = {
            "events": len(x),
            "pairs": len(p),
            "both": len(q),
            "trades": len(b),
            "full": compare(y, cal),
            "filled": compare(f, cal),
            "weighted": np.average(f.net - f.peerNet, weights=f.paid),
            "amount": f.paid.sum(),
            "total": b.paid.sum(),
        }
    print(out)
    (HERE / "comparison.json").write_text(
        json.dumps(out, indent=2, allow_nan=False) + "\n"
    )


if __name__ == "__main__":
    main()
