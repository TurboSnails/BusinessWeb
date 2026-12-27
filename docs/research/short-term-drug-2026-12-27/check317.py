"""Post hoc concentration audit. Never used to select trades."""

import json

import numpy as np
import pandas as pd

from study317 import HERE, base, csv, lib


def detail(df):
    d = df.groupby("day")[["net", "industry"]].mean()
    return {
        "days": len(d),
        "net": base.avg(d.net),
        "industry": base.avg(d.industry),
        "median": float(d.net.median()) if len(d) else None,
    }


def pairs(m, e, z):
    v, s = base.raw_tape(m)
    out = []
    for t, g in e[e.V].groupby("t"):
        j = np.flatnonzero(
            m.pool[t] & np.isfinite(v[t]) & np.isfinite(v[t - 1]) & (m.c[t - 1] > 0)
        )
        other = j[base.pattern(m, v, s, t, j)[1] & ~np.isin(j, z.loc[z.t == t, "j"])]
        for r in g.itertuples():
            candidate = other[m.ind[t, other] == m.ind[t, r.j]]
            if len(candidate) < 5:
                continue
            _, net, _, status = m.legs(t, candidate, t + 11)
            assert np.isfinite(net).all() and (status < 3).all()
            out.extend(
                (r.id, m.codes[k], p) for k, p in zip(candidate, net, strict=True)
            )
    return pd.DataFrame(out, columns=["id", "peer", "net"])


def main():
    assert lib.CUT <= pd.Timestamp("2023-11-01")
    m = lib.Market()
    z, e, o = [
        pd.read_csv(HERE / (name + ".csv.gz"), dtype={"code": str, "id": str})
        for name in ["selection", "events", "orders"]
    ]
    other = pairs(m, e, z)
    csv(other, "twins")
    result = {}
    for k in ["RV", "EV", "CV"]:
        x = e[e[k]].dropna(subset=base.REFS).copy()
        daily = x.groupby("day").net.mean()
        orders = o[o.rule == k].merge(
            x[["day", "id", "code", "buy"]],
            on=["code", "buy"],
            validate="one_to_one",
            how="left",
        )
        assert orders.day.notna().all()
        best = orders.loc[orders.pnl.idxmax()]
        x["paired"] = x.id.map(other.groupby("id").net.mean())
        b = x.dropna(subset=["paired"]).groupby("day")[["net", "paired"]].mean()
        result[k] = {
            "all": detail(x),
            "drop1": detail(x[~x.day.isin(daily.nlargest(1).index)]),
            "drop5": detail(x[~x.day.isin(daily.nlargest(5).index)]),
            "exclude2020": detail(x[~x.day.between("2020-01-01", "2020-02-29")]),
            "exclude789": detail(x[x.code != "600789"]),
            "best": best.to_dict(),
            "exBest": orders.pnl.sum() - best.pnl,
            "exEarly": orders[
                ~orders.day.between("2020-01-01", "2020-02-29")
            ].pnl.sum(),
            "twins": {
                "events": int(x.paired.notna().sum()),
                "days": len(b),
                "net": base.avg(b.net),
                "peer": base.avg(b.paired),
                "diff": base.avg(b.net - b.paired),
            },
        }
    path = base.store.market_dir("cn") / "prices.parquet"
    q = pd.read_parquet(
        path,
        filters=[
            ("code", "==", "600789"),
            ("date", ">=", pd.Timestamp("2020-01-10")),
            ("date", "<=", pd.Timestamp("2020-02-06")),
        ],
        columns=[
            "date",
            "open",
            "close",
            "volume",
            "ref_close",
            "is_st",
            "is_suspended",
        ],
    ).sort_values("date")
    q["upper"] = np.floor(q.ref_close * 110 + 0.500001) / 100
    q["lower"] = np.floor(q.ref_close * 90 + 0.500001) / 100
    q.to_csv(HERE / "case.csv", index=False)
    (HERE / "checks.json").write_text(
        json.dumps(result, allow_nan=False, default=float, indent=2) + "\n"
    )


if __name__ == "__main__":
    main()
