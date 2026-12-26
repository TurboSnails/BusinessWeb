"""Announcement-timed stock trades and five-dimensional market/industry comparisons."""

import gzip
import json
import sys

import numpy as np
import pandas as pd

from roster246 import HERE, lib

RB = HERE.parent / "short-term-rebalance-2026-12-26"
sys.path.insert(0, str(RB))
from rebalance221 import matrix, portfolio

RULES = "AWVR"
DISTINCT = ["1209105820", "1210004514"]


def save(name, x):
    if name.endswith(".csv.gz"):
        b = x.to_csv(index=False).encode()
    else:
        b = (
            json.dumps(
                x,
                ensure_ascii=False,
                allow_nan=False,
                indent=None if name.endswith(".gz") else 2,
                default=float,
            )
            + "\n"
        ).encode()
    (HERE / name).write_bytes(gzip.compress(b, mtime=0) if name.endswith(".gz") else b)


def features(m, t, pool):
    def ret(days):
        return m.c[t, pool] / m.close_ff[t - days, pool] - 1

    f = pd.DataFrame(
        {
            "cap": m.cap[t, pool],
            "r20": ret(20),
            "adv": m.adv[t, pool],
            "r5": ret(5),
            "ratio": m.amt[t, pool] / m.adv[t, pool],
        }
    )
    assert np.isfinite(f.to_numpy()).all()
    return f


def nearest(ranks, i, candidates):
    dist = np.square(ranks[candidates] - ranks[i]).sum(axis=1)
    return candidates[np.lexsort((candidates, dist))[:5]]


def build(m, z):
    z = z[z.tag == "use"].copy()
    z["t"] = m.days.get_indexer(z.day)
    z["j"] = m.codes.get_indexer(z.code)
    assert z.t.min() > 20 and z.t.max() + 27 <= m.last and z.j.min() >= 0
    assert (m.days[z.t + 1] == pd.to_datetime(z.entry)).all()
    z["eligible"] = m.pool[z.t, z.j]
    records = []
    refs = []
    for t, g in z[z.eligible].groupby("t"):
        pool = np.flatnonzero(m.pool[t])
        f = features(m, t, pool)
        ranks = (f.rank(method="average").to_numpy() * 2).astype("int64")
        other = np.flatnonzero(~np.isin(pool, g.j))
        med = f.r5.median()
        q = m.legs(t, pool, t + 6)
        l = m.legs(t + 1, pool, t + 7)
        assert max(q[-1].max(), l[-1].max()) < 3
        for row in g.itertuples():
            j = row.j
            h = np.searchsorted(pool, j)
            assert pool[h] == j
            ret = m.c[t, j] / m.close_ff[t - 1, j] - 1
            gap = m.o[t + 1, j] / m.c[t, j] - 1 if m.o[t + 1, j] > 0 else np.nan
            close_rel = f.r5.iloc[h] - med
            high = f.ratio.iloc[h] >= 1
            item = {
                "id": row.id,
                "code": row.code,
                "type": row.type,
                "entry": row.entry,
                "day": row.day,
                "explicit": row.explicit,
                "t": t,
                "j": j,
                "split": bool(m.explore[j]),
                "prior5": f.r5.iloc[h],
                "relative": close_rel,
                "ratio": f.ratio.iloc[h],
                "day_return": ret,
                "gap": gap,
                "W": row.type == "A" and close_rel < 0,
                "V": row.type == "A" and close_rel < 0 and high,
            }
            a = nearest(ranks, h, other)
            b = nearest(ranks, h, other[m.ind[t, pool[other]] == m.ind[t, j]])
            item.update(
                matched=len(a) == 5 and len(b) >= 3,
                gross=q[0][h],
                net=q[1][h],
                stress=q[2][h],
                status=q[3][h],
                late=l[1][h],
                late_status=l[3][h],
            )
            for name, w in [("X", a), ("Y", b)]:
                for metric, y in [
                    ("gross", q[0]),
                    ("net", q[1]),
                    ("late", l[0]),
                    ("prior", f.r5.to_numpy()),
                    ("ret", m.c[t, pool] / m.close_ff[t - 1, pool] - 1),
                ]:
                    item[name + metric] = y[w].mean() if len(w) else np.nan
                for ix in w:
                    refs.append(
                        {
                            "id": row.id,
                            "entry": row.entry,
                            "ref": name,
                            "code": m.codes[pool[ix]],
                            "j": pool[ix],
                            "gross": q[0][ix],
                            "net": q[1][ix],
                            "late": l[0][ix],
                            "status": q[3][ix],
                            "distance": np.square(ranks[h] - ranks[ix]).sum(),
                            **f.iloc[ix].to_dict(),
                        }
                    )
            records.append(item)
    return pd.DataFrame(records), pd.DataFrame(refs), z


def group(x, k):
    return x[x.type == k] if k in "AR" else x[x[k]]


def metric(x, cal, ref):
    c = x[ref + "gross"]
    delta = x.net - c

    def by(d):
        return d.groupby(pd.to_datetime(x.day)).mean()

    d = by(delta)

    def mean(s):
        v = by(s).mean()
        return float(v) if np.isfinite(v) else None

    b = lib.boot(d, pd.Series(1.0, index=d.index), cal, 5)
    checks = {
        "early": mean(delta.where(x.day < "2021")),
        "recent": mean(delta.where(x.day >= "2021")),
        "split1": mean(delta.where(x.split)),
        "split2": mean(delta.where(~x.split)),
        "explicit": mean(delta.where(x.explicit)),
        "double": mean(x.stress - c),
        "late": mean(x.late - x[ref + "late"]),
        "trim": d.drop(d.nlargest(5).index).mean(),
    }
    return {
        **b,
        "checks": checks,
        "paid": mean(x.net - x[ref + "net"]),
        "no_second": mean(delta.where(~x.id.isin(DISTINCT))),
        "prior": mean(x.prior5 - x[ref + "prior"]),
        "day_return": mean(x.day_return - x[ref + "ret"]),
        "median": d.median(),
    }


def score(m, z, book):
    x = z[z.matched]
    g = x.groupby("day").mean(numeric_only=True)
    q = {
        "signals": len(z),
        "n": len(x),
        "dates": len(g),
        "raw": z.groupby("day").net.mean().mean(),
        "gross": g.gross.mean(),
        "net": g.net.mean(),
        "no_buy": int((x.status == 1).sum()),
        "stuck": int((x.status == 2).sum()),
        "win": (x.loc[x.status != 1, "net"] > 0).mean(),
        "prior": g.prior5.mean(),
        "day_return": g.day_return.mean(),
        "gap": g.gap.mean(),
        "explicit": int(x.explicit.sum()),
        "years": g.net.groupby(g.index.str[:4]).mean().to_dict(),
    }
    for ref in "XY":
        q[ref] = metric(x, m.days, ref)
    q["p"] = max(q[ref]["p_boot"] or 1.0 for ref in "XY")
    q["eligible"] = bool(
        len(g) >= 60
        and len(x) >= len(z) * 0.9
        and q["net"] > 0
        and book["nav"] > 1e6
        and not book["open"]
        and all(
            q[r]["mean"] >= 0.0025
            and (q[r]["t_hac"] or 0) >= 3
            and all(v is not None and v > 0 for v in q[r]["checks"].values())
            for r in "XY"
        )
    )
    return q


def main():
    assert lib.CUT <= pd.Timestamp("2023-11-01")
    m = lib.Market()
    assert m.days.max() < lib.CUT
    roster = pd.read_csv(HERE / "roster.csv", dtype={"id": str, "code": str})
    x, ref, cover = build(m, roster)
    save("events.csv.gz", x)
    save("peers.csv.gz", ref)
    save("coverage.csv.gz", cover)
    by_id = {k: g for k, g in ref.groupby("id")}
    paths = []
    for r in x[x.matched].itertuples():
        t = r.t
        peers = by_id[r.id]
        for lag in range(-5, 7):
            row = {
                "id": r.id,
                "lag": lag,
                "date": m.days[t + lag].strftime("%F"),
                "index": 100 * m.close_ff[t + lag, r.j] / m.c[t, r.j],
            }
            for k in "XY":
                ix = peers.loc[peers.ref == k, "j"].to_numpy()
                row[k] = 100 * np.mean(m.close_ff[t + lag, ix] / m.c[t, ix])
            paths.append(row)
    save("paths.csv.gz", pd.DataFrame(paths))
    m.op = matrix(m, "open")
    m.ref = matrix(m, "ref_close")
    books = {}
    tests = {}
    for k in RULES:
        f = group(x, k)
        assert not f.duplicated(["code", "day"]).any()
        books[k] = portfolio(m, f)
        tests[k] = score(m, f, books[k]["summary"])
    for k, p in lib.holm({k: a["p"] for k, a in tests.items()}).items():
        tests[k].update(holm=p, watch=bool(tests[k]["eligible"] and p <= 0.05))
    save("books.json.gz", books)
    save(
        "results.json",
        {"tests": tests, "accounts": {k: b["summary"] for k, b in books.items()}},
    )


if __name__ == "__main__":
    main()
