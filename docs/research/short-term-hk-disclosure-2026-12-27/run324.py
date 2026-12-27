"""L-324, only alert titles available before the signal. Old S attribution is separate."""

import hashlib
import json
import sys

import numpy as np
import pandas as pd
from titles324 import HERE, mark, previous, source

PREV = HERE.parent / "short-term-gap-hk-2026-12-25"
sys.path.insert(0, str(PREV))
# isort: split
import panel184 as old
import run184 as orig

RULES = ["P", "W", "PU", "PD", "WU", "WD"]


def bucket(move):
    return np.where(move >= 0.03, 1, np.where(move <= -0.03, -1, 0))


def panel(raw, m, counts):
    z, omit = mark(raw, m.days, old.release)
    _, formal, _ = old.notices(m.days)
    z = z[z.day.between(old.START, old.END)]
    counts["outsideIntraday"] = len(z)
    z = z[~z.duplicated(["code", "t"], keep=False)]
    counts["single"] = len(z)
    z = z[[r.code not in formal[r.t] for r in z.itertuples()]].copy()
    counts["noResults"] = len(z)
    for i, s in formal.items():
        omit[i].update(s)
    z["j"] = m.codes.get_indexer(z.code)
    z = z[z.j >= 0]
    counts["inPrices"] = len(z)
    z = z[m.pool[z.t, z.j]].sort_values(["day", "code"]).reset_index(drop=True)
    counts["eligible"] = len(z)
    z["move"] = m.c[z.t, z.j] / m.c[z.t - 1, z.j] - 1
    z["bucket"] = bucket(z.move)
    for k in "PW":
        z[k] = z.kind == k
        z[k + "U"] = z[k] & (z.bucket == 1)
        z[k + "D"] = z[k] & (z.bucket == -1)
    assert (z.time < z.day + pd.Timedelta(hours=9)).all()
    return z, omit


def sample(z):
    a = z.drop_duplicates("news").copy()
    a["digest"] = a.news.map(lambda s: hashlib.sha256(s.encode()).hexdigest())
    return (
        a.sort_values(["kind", "digest"])
        .groupby("kind")
        .head(15)[["kind", "news", "path", "digest"]]
    )


def pairs(m, a, blocked):
    rows = []
    for t, g in a.groupby("t"):
        j = np.flatnonzero(m.pool[t] & ~m.codes.isin(blocked[t]))
        y = m.features(t, j)
        for i, r in g.iterrows():
            ref = m.features(t, [r.j])[0]
            ok = bucket(m.c[t, j] / m.c[t - 1, j] - 1) == r.bucket
            yy, jj = y[ok], j[ok]
            ids = orig.nearest(ref, yy, jj)
            rows.append([i, t, r.j, True, *ref])
            rows.extend([i, t, jj[k], False, *yy[k]] for k in ids)
    p = pd.DataFrame(
        rows, columns=["key", "t", "j", "signal", "gap", "intra", "ret20", "logadv"]
    )
    p["code"] = m.codes[p.j]
    for delay in (0, 1):
        t = p.t.to_numpy() + delay
        j = p.j.to_numpy()
        gross, net, stress, status = m.legs(t, j, t + 11)
        assert np.isfinite([gross, net, stress]).all() and (status != 3).all()
        for label, val in zip(
            ["gross", "net", "stress", "status"], [gross, net, stress, status]
        ):
            p[label + str(delay)] = val
        p["zero" + str(delay)] = np.where(status == 2, -1, net)
        p["gross_zero" + str(delay)] = np.where(status == 2, -1, gross)
    p["open_raw"] = m.raw_o[p.t + 1, p.j]
    q = p[p.signal].set_index("key").drop(columns=["t", "j", "code", "signal"])
    b = p[~p.signal].groupby("key")
    v = a.join(q).join(b[q.columns].mean().add_prefix("ctrl_"))
    v["n"] = b.size().reindex(v.index, fill_value=0)
    for k, name, ctrl in [
        ("main", "net0", "gross0"),
        ("delay", "net1", "gross1"),
        ("double", "stress0", "gross0"),
        ("zero", "zero0", "gross_zero0"),
        ("both", "net0", "net0"),
    ]:
        v[k] = v[name] - v["ctrl_" + ctrl]
    return v, p


def overlay(raw):
    a = pd.read_csv(
        PREV / "events.csv",
        dtype={"code": str, "news": str},
        parse_dates=["time", "day"],
    )
    a = a[a.S].reset_index(drop=True)
    z = previous(raw, a).join(a[["net0", "main", "report_period"]])
    z["group"] = z.lastKind.fillna("none")
    tables = {}
    for col in ("net0", "main"):
        g = z.dropna(subset=[col])
        z[col + "Share"] = (
            g[col] / g.groupby("day")[col].transform("size") / g.day.nunique()
        )
        target = g.groupby("day")[col].mean().mean()
        assert np.isclose(z[col + "Share"].sum(), target)
        tables[col] = {}
        for name, sub in [("all", g), ("any", g[g.nAlerts > 0]), *g.groupby("group")]:
            y = sub.groupby("day")[col].mean()
            tables[col][name] = {
                "n": len(sub),
                "days": len(y),
                "avg": y.mean(),
                "contribution": z.loc[sub.index, col + "Share"].sum(),
            }
    z.to_csv(HERE / "prior.csv", index=False)
    return tables


def main():
    raw, counts = source()
    prior = overlay(raw)
    print(prior, flush=True)
    m = old.Market()
    a, b = panel(raw, m, counts)
    sample(a).to_csv(HERE / "sample.csv", index=False)
    print(counts, flush=True)
    v, p = pairs(m, a, b)

    def write(df, name):
        df.to_csv(
            HERE / (name + ".csv.gz"),
            index=False,
            compression={"method": "gzip", "mtime": 0},
        )

    write(v, "events")
    write(p, "pairs")
    tests, accounts, trades, curves = {}, {}, {}, {}
    for k in RULES:
        g = v[v[k]]
        tests[k] = orig.summary(g, m.days)
        for sl in (1, 2):
            key = k + str(sl)
            accounts[key], curves[key], trades[key] = orig.replay(m, g, sl)
    orig.holm(tests)
    write(pd.concat(trades, names=["run", "order"]).reset_index(), "orders")
    write(pd.concat(curves, names=["run", "date"]).reset_index(), "curves")
    for k, r in tests.items():
        acc = accounts[k + "1"]
        r["watch"] = bool(
            r["watch"]
            and r["matched"] >= 0.8 * r["n"]
            and r["t"] >= 3
            and r["full"]["net0"] > 0
            and r["avg"]["main"] >= 0.0025
            and acc["nav"] > 1e6
            and not acc["end_positions"]
        )
        print(
            k,
            r["n"],
            r["days"],
            r["matched_days"],
            r["full"]["net0"],
            r["avg"]["main"],
            r["t"],
            r["holm"],
            acc["cagr"],
            acc["dd"],
            r["watch"],
            flush=True,
        )
    out = {
        "counts": counts,
        "results": tests,
        "accounts": accounts,
        "prior": prior,
        "start": "2010-01-01",
        "last": str(m.days[-1].date()),
    }
    (HERE / "results.json").write_text(
        json.dumps(out, indent=2, allow_nan=False, default=float) + "\n"
    )


if __name__ == "__main__":
    main()
