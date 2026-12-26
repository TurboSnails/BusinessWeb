"""Post-hoc overlap and pre-cutoff stock-return checks, no trade substitution."""

import json
from collections import Counter

import numpy as np
import pandas as pd

from stats220 import interval, load, summarize
from waiver220 import (
    CUT,
    DS,
    HERE,
    IX,
    constant,
    design,
    eligible,
    m,
    market,
    prices,
)

TOL = np.array([20.0, 0.05, 0.03])


def neighbors(x, y):
    z = abs(x - y) / TOL
    good = np.flatnonzero((z <= 1 + 1e-12).all(axis=1))
    return good[np.argsort(z[good].sum(axis=1), kind="stable")[:5]]


def stock_changes(x):
    v = x[x.entry.map(lambda d: DS[IX[d] + 5] < CUT)]
    tape = pd.read_parquet(
        HERE.parents[2] / "research-py/factor-data/cn/prices.parquet",
        filters=[
            ("date", ">=", pd.Timestamp("2019-01-01")),
            ("date", "<", pd.Timestamp(CUT)),
            ("code", "in", sorted(v.symbol.unique())),
        ],
        columns=["date", "code", "open", "adj_factor", "is_suspended", "volume"],
    )
    assert tape.date.max() < pd.Timestamp(CUT)
    tape = tape[
        (tape.volume > 0)
        & (tape.open > 0)
        & (~tape.is_suspended)
        & (tape.adj_factor > 0)
    ]
    d = {
        (r.code, r.date.strftime("%Y-%m-%d")): (r.open, r.adj_factor)
        for r in tape.itertuples()
    }
    returns = {}
    for row in v.itertuples():
        i = IX[row.entry]
        z = [d.get((row.symbol, h)) for h in DS[i : i + 6]]
        if all(z) and len({t[1] for t in z}) == 1:
            returns[row.Index] = z[-1][0] / z[0][0] - 1
    return pd.Series(returns, dtype=float)


def metrics(a, cols):
    if not len(a):
        return {"n": 0}
    return summarize(a, cols)


def main():
    info, q, em, _ = market()
    cp = prices()
    models = load("models").set_index("entry")
    f = load("pairs")
    x = load("legs")
    good = x[x.state == "ok"].copy()
    good["stock_raw"] = stock_changes(good)
    good["other_raw"] = good.gross - good.stock_raw
    good["box"] = False
    good["lev"] = np.nan
    good["peers"] = ""
    good["predicted"] = np.nan
    good["local"] = np.nan
    cp_counts = Counter()
    anomaly = {}
    for d, block in good.groupby("entry"):
        i = IX[d]
        a = DS[i : i + 5]
        last = a[-1]
        for r in block.itertuples():
            p = [cp[r.code].get(h) for h in a]
            cp_counts[
                "missing" if None in p else "changed" if len(set(p)) > 1 else "stable"
            ] += 1
        targets = set(f[f.entry == d].code)
        all_six = set(x[x.entry == d].code)
        base = []
        broad = []
        for k in sorted(info):
            if k in targets or not eligible(k, i, info, q, em):
                continue
            if not all(m.good(q, em, k, h) and em[k][h][1] > 0 for h in [d, last]):
                continue
            v = em[k][d][1]
            c = q[k][d][1]
            row = [v, c / v - 1, em[k][last][1] / v - 1, q[k][last][1] / c - 1]
            if constant(cp[k], a):
                base.append(row)
            if k not in all_six:
                broad.append([k, *row])
        if d in models.index and models.loc[d, "valid"]:
            assert models.loc[d, "n"] == len(base)
            values = np.array(base)[:, :3]
            v, p, u = values.T
            mat = np.array(
                [np.ones(len(u)), u, abs(u), v / 100 - 1, p, u * (v / 100 - 1)]
            ).T
            inv = np.linalg.pinv(mat)
            lo, hi = values.min(axis=0), values.max(axis=0)
            for r in block.itertuples():
                feat = np.array([r.initial, r.premium_1, r.change])
                good.at[r.Index, "box"] = bool(np.all((lo <= feat) & (feat <= hi)))
                weights = design(r._asdict()) @ inv
                lev = float(weights @ weights)
                good.at[r.Index, "lev"] = lev
                if r.code == "123029" and d == "2020-10-16":
                    anomaly = {
                        "low": lo.tolist(),
                        "high": hi.tolist(),
                        "point": feat.tolist(),
                        "leverage": lev,
                        "residual": r.residual,
                        "observed": r.inner,
                        "predicted": r.inner - r.residual / r.scale,
                        "n": len(base),
                    }
        if broad:
            array = np.array([v[1:] for v in broad])
            for r in block.itertuples():
                ids = neighbors(array[:, :3], [r.initial, r.premium_1, r.change])
                if not len(ids):
                    continue
                y = array[ids, 3].mean()
                good.at[r.Index, "peers"] = " ".join(broad[j][0] for j in ids)
                good.at[r.Index, "predicted"] = y
                good.at[r.Index, "local"] = (r.inner - y) * r.scale
    good[
        [
            "id",
            "code",
            "role",
            "entry",
            "stock_raw",
            "other_raw",
            "box",
            "lev",
            "peers",
            "predicted",
            "local",
        ]
    ].to_csv(
        HERE / "check.csv.gz", index=False, compression={"method": "gzip", "mtime": 0}
    )
    out = {"cp": dict(cp_counts), "example": anomaly}
    v = good[good.role == "T"].dropna(subset=["local"])
    out["single"] = metrics(v, ["local", "rerating", "net"])
    for k, g in [("pre", v[v.entry < "2024"]), ("post", v[v.entry >= "2024"])]:
        out["single_" + k] = metrics(g, ["local", "rerating", "net"])
    f = f[f.group == "ok"].set_index("id")
    f["box"] = good.groupby("id").box.sum() == 6
    for col in ["local", "stock_raw", "other_raw"]:
        b = good.loc[good.role == "B"].groupby("id")[col]
        f["T_" + col] = good[good.role == "T"].set_index("id")[col]
        f[col] = f["T_" + col] - b.mean().where(b.count() == 5)
    for k, y, extra in [
        ("box", f[f.box], ["residual"]),
        (
            "raw",
            f.dropna(subset=["stock_raw"]),
            ["stock_raw", "other_raw", "T_stock_raw", "T_other_raw"],
        ),
        ("local", f.dropna(subset=["local"]), ["local", "T_local"]),
    ]:
        for suf, z in [
            ("", y),
            ("_pre", y[y.entry < "2024"]),
            ("_post", y[y.entry >= "2024"]),
        ]:
            out[k + suf] = metrics(z, ["excess", "rerating", "T_net", *extra])
        if len(y):
            out[k]["ci"] = interval(y.groupby("entry")[extra[0]].mean())
    (HERE / "check.json").write_text(
        json.dumps(out, indent=2, allow_nan=False, default=float) + "\n"
    )
    print(out)


if __name__ == "__main__":
    main()
