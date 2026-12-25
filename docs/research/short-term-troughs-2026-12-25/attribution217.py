"""Exploratory attribution only. See CHECK.md. Choose neighbours before checking future outcomes."""

import numpy as np
import pandas as pd

from audit217 import load
from trough217 import CUT, HERE, RULES, save

# isort: split
from scan import boot, store

W = np.array([0.005, 0.005, 0.01, np.log(5)])


def history(f):
    assert CUT <= pd.Timestamp("2023-11-01")
    r = pd.read_parquet(
        store.market_dir("cn") / "prices.parquet",
        columns=["date", "code", "close_adj"],
        filters=[("date", ">=", pd.Timestamp("2008-01-01")), ("date", "<", CUT)],
    )
    p = r.pivot(index="date", columns="code", values="close_adj")
    assert (p.index[f.t] == f.date).all() and (p.columns[f.j] == f.code).all()
    x = p.to_numpy()
    a = x[f.t.to_numpy()[None, :] + np.arange(-21, 1)[:, None], f.j.to_numpy()]
    assert (a > 0).all()
    np.testing.assert_allclose(a[-1] / a[-2], f.tc)
    return np.column_stack(
        [
            a[-1] / f.floor - 1,
            f.tc - 1,
            np.std(a[1:-1] / a[:-2] - 1, axis=0, ddof=1),
            np.log(f.cap),
        ]
    ), p.index


def candidates(x, idx, other):
    dist = np.abs(x[idx] - x[other]) / W
    ok = np.flatnonzero((dist <= 1 + 1e-8).all(axis=1))
    return other[ok[np.argsort(dist[ok].sum(axis=1), kind="stable")[:3]]]


def compare(f, x, name):
    flag = f[name].to_numpy()
    net = f.net.to_numpy()
    risk = np.where(f.breach < 0, np.nan, f.breach > 0)
    results = []
    for (_, rule), group in f.groupby(["t", "rule"]):
        ix = group.index.to_numpy()
        other = ix[~flag[ix]]
        if not len(other) or not flag[ix].any():
            continue
        assert group.code.is_monotonic_increasing
        for i in ix[flag[ix]]:
            peers = candidates(x, i, other)
            if (
                not len(peers)
                or not np.isfinite(risk[i])
                or not np.isfinite(risk[peers]).all()
            ):
                continue
            allvalid = other[np.isfinite(risk[other])]
            results.append(
                [
                    f.date.iat[i],
                    rule,
                    f.code.iat[i],
                    name,
                    "|".join(f.code.iloc[peers]),
                    risk[i],
                    risk[allvalid].mean(),
                    risk[peers].mean(),
                    net[i],
                    net[peers].mean(),
                    x[i, 0],
                    x[allvalid, 0].mean(),
                    x[peers, 0].mean(),
                    x[i, 2],
                    x[allvalid, 2].mean(),
                    x[peers, 2].mean(),
                ]
            )
    return pd.DataFrame(
        results,
        columns=[
            "date",
            "rule",
            "code",
            "signal",
            "peers",
            "own",
            "raw",
            "matched",
            "net",
            "other_net",
            "height",
            "raw_height",
            "matched_height",
            "vol",
            "raw_vol",
            "matched_vol",
        ],
    )


def stats(f, g, k, signal, cal):
    a = g if k == "all" else g[g.rule == k]
    n = int((f[signal] if k == "all" else (f[signal] & (f.rule == k))).sum())
    z = a.groupby("date").mean(numeric_only=True)
    d = z.own - z.matched
    out = dict(
        n=n,
        used=len(a),
        coverage=len(a) / n,
        **z.mean().to_dict(),
        delta_net=(z.net - z.other_net).mean(),
        **boot(d, pd.Series(1.0, index=d.index), cal, 5),
    )
    print(
        signal,
        k,
        len(a),
        n,
        *[
            round(out[m] * 100, 3)
            for m in (
                "own",
                "raw",
                "matched",
                "mean",
                "height",
                "raw_height",
                "matched_height",
                "net",
                "delta_net",
            )
        ],
        round(out["t_hac"], 3),
        flush=True,
    )
    return out


def main():
    f = load()
    x, cal = history(f)
    records = {}
    summary = {}
    for signal in ["P2", "up"]:
        g = records[signal] = compare(f, x, signal)
        summary[signal] = {k: stats(f, g, k, signal, cal) for k in ["all", *RULES]}
    save("attribution.json", summary)
    pd.concat(records.values()).to_csv(
        HERE / "pairs.csv.gz", index=False, compression={"method": "gzip", "mtime": 0}
    )


if __name__ == "__main__":
    main()
