"""Ex post channel and concentration audit. Only use this after generating all returns."""

import numpy as np
import pandas as pd

from replay235 import frame
from run235 import HERE, REFS, lib, write
from source235 import read


def panels(e):
    raw = pd.read_parquet(
        lib.store.market_dir("cn") / "prices.parquet",
        columns=["code", "date", "open", "close", "volume"],
        filters=[
            ("date", "<", min(lib.CUT, pd.Timestamp("2023-11-01"))),
            ("code", "in", ["601636", "300451", "300031"]),
        ],
    )
    cases = []
    for ann, sold, qty in [
        ("1206407041", "2019-06-27", 101400),
        ("1207960746", "2020-06-23", 22572),
        ("1208023400", "2020-07-10", 1556110),
    ]:
        r = e[e.id == ann].iloc[0]
        assert r.V
        p = (
            raw[(raw.code == r.code) & (raw.date <= pd.Timestamp(r.day))]
            .sort_values("date")
            .tail(11)
            .copy()
        )
        p["change"] = p.volume.pct_change()
        p["id"] = ann
        p = p.iloc[1:].copy()
        p["sold"] = np.where(p.date == pd.Timestamp(sold), qty, np.nan)
        p["share"] = p.sold / p.volume
        assert len(p) == 10 and p.sold.notna().sum() == 1 and p.share.max() <= 1
        up = p.close > p.open
        down = p.close < p.open
        assert min(up.sum(), down.sum()) >= 3
        assert (p.change[up] > 0).mean() >= 2 / 3 and (
            p.change[down] < 0
        ).mean() >= 2 / 3
        assert p.volume[up].mean() >= 1.3 * p.volume[down].mean()
        cases.append(p)
    pd.concat(cases).to_csv(HERE / "cases.csv", index=False)


def stats(g):
    return {
        "n": len(g),
        "win": (g.net > 0).mean(),
        "net": g.net.mean(),
        "median": g.net.median(),
        **g[REFS].mean().to_dict(),
    }


def main():
    e = frame("events.csv.gz")
    panels(e)
    docs = pd.DataFrame(read(HERE / "documents.json.gz"))
    c = frame("check.csv")
    assert (
        len(docs.merge(c, on=["id", "code", "group"], validate="one_to_one"))
        == len(docs)
        == len(c)
        == 80
    )
    x = (
        e[e.V]
        .merge(c, on=["id", "code", "group"], validate="one_to_one")
        .sort_values("net", ascending=False)
    )
    assert len(x) == e.V.sum() == x.buy.nunique()
    a = x.merge(frame("peers.csv.gz")[["id", "control", "paid"]], on="id").dropna(
        subset=["control"]
    )
    t = frame("orders.csv.gz")
    t = t[(t.rule == "V") & (t.delay == 0)].sort_values("pnl", ascending=False)
    assert len(t) == len(x)
    report = {
        "by_route": {k: stats(g) for k, g in x.groupby("evidence")},
        "subperiod": {
            k: stats(g) for k, g in x.groupby(np.where(x.day < "2021", "early", "late"))
        },
        "trim_net": [stats(x.iloc[i:]) for i in range(11)],
        "pnl_without_top": [float(t.iloc[i:].pnl.sum()) for i in range(11)],
        "same_pattern_without_top": [
            float((a.net - a.control).iloc[i:].mean()) for i in range(11)
        ],
    }
    write("attribution.json", report)


if __name__ == "__main__":
    main()
