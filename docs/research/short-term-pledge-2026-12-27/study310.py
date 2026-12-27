"""L-310. Only observable events and volumes are used in entry rules."""

import gzip
import json
import sys
from hashlib import sha256

import numpy as np
import pandas as pd

from source310 import HERE, events, source

PREV = HERE.parent / "short-term-preview-2026-12-27"
sys.path.insert(0, str(PREV))
# isort: split
import preview295 as lib

base = lib.base
TESTS = ["B", "BR", "BD", "BV", "R", "RR", "RD", "RV"]
FORCED = HERE.parent / "short-term-forced-2026-12-26/tags.json.gz"


def digest():
    files = [
        HERE / name
        for name in (
            "PLAN.md",
            "source310.py",
            "fetch310.py",
            "supplement.json.gz",
            "repledge.json.gz",
            "study310.py",
        )
    ] + [
        FORCED,
        PREV / "preview295.py",
        lib.PRIOR / "study218.py",
        HERE.parent / "short-term-stake-block-2026-12-25/study216.py",
        base.HERE / "l185.py",
        base.EARLIER / "scan.py",
        base.EARLIER / "account.py",
        base.VOL / "l173.py",
        base.OLD / "engine.py",
    ]
    return sha256(b"".join(f.read_bytes() for f in files)).hexdigest()


def arrange(m):
    raw, stats = source()
    z = events(raw, m.days)
    stats["distinct"] = len(z)
    z["j"] = m.codes.get_indexer(z.code)
    stats["absent"] = int((z.j < 0).sum())
    z = z[z.j >= 0].copy()
    z["buy"] = m.days[z.t + 1]
    z["weekend"] = z.day != z.date
    z["midnight"] = z.stamp.str[11:19] == "00:00:00"
    z["pathGap"] = (
        pd.to_datetime(z.path.str.split("/").str[1]) - pd.to_datetime(z.stamp.str[:10])
    ).dt.days
    assert (
        (z.day >= z.date).all()
        and (m.days[z.t - 1] < z.date).all()
        and z.t.max() + 32 <= m.last
    )
    return z, stats


def assign(e):
    for k in ["B", "R"]:
        e[k] = e.kind.eq(k)
        e[k + "R"] = e[k] & e["repeat"]
        e[k + "D"] = e[k] & (e.ret20 <= -0.10)
        e[k + "V"] = e[k] & e.V
    return e


def twins(m, e, z, v, s):
    rows = []
    for t, g in e[e.V].groupby("t"):
        ids = np.flatnonzero(
            m.pool[t] & np.isfinite(v[t]) & np.isfinite(v[t - 1]) & (m.c[t - 1] > 0)
        )
        ids = ids[
            base.pattern(m, v, s, t, ids)[1] & ~np.isin(ids, z.loc[z.t == t, "j"])
        ]
        for row in g.itertuples():
            other = ids[m.group[t, ids] == m.group[t, row.j]]
            if len(other) < 5:
                continue
            _, net, _, st = m.legs(t, other, t + 11)
            assert (st < 3).all() and np.isfinite(net).all()
            rows.extend(
                (row.id, m.codes[j], r) for j, r in zip(other, net, strict=True)
            )
    return pd.DataFrame(rows, columns=["id", "peer", "net"])


def follow(e):
    a = pd.DataFrame(json.loads(gzip.decompress(FORCED.read_bytes())))
    a = a[a.group == "active"].copy()
    a["date"] = pd.to_datetime(a.date)
    y = e[
        e.day.between(
            pd.Timestamp("2017-05-27"),
            pd.Timestamp("2023-06-12"),  # 2023-08-11 minus 60 calendar days
        )
    ][["day", "code", "id"]]
    z = y.merge(a[["date", "code", "id"]].rename(columns={"id": "nextId"}), on="code")
    z = (
        z[(z.date - z.day).dt.days.between(1, 60)]
        .sort_values(["date", "nextId"])
        .drop_duplicates("id")
    )
    return y.merge(z, how="left", on=["day", "code", "id"])


def avg(x):
    return float(x.mean()) if len(x) else None


def diagnostic(x, e, c, f):
    d = (
        x.dropna(subset=base.REFS)
        .groupby("day")[["net", "gross", "stress", "ret", "ret20"]]
        .mean()
    )
    at = f[f.id.isin(x.id)]
    extra = {
        "follow": len(at),
        "active": int(at.nextId.notna().sum()),
        "positive": int((d.net > 0).sum()),
        "median": d.net.median(),
        "early": avg(d.net[d.index.year < 2021]),
        "recent": avg(d.net[d.index.year >= 2021]),
        "ex2018": avg(d.net[d.index.year != 2018]),
        "days2018": int((d.index.year == 2018).sum()),
        "drop5": avg(d.net.sort_values().iloc[:-5]),
    }
    if x.V.all():
        q = x[["id", "day", "net"]].copy()
        q["twin"] = q.id.map(c.groupby("id").net.mean())
        z = q.dropna().groupby("day")[["net", "twin"]].mean()
        other = e[(e.kind == x.kind.iloc[0]) & ~e.V].groupby("day").net.mean()
        diff = (q.groupby("day").net.mean() - other).dropna()
        extra.update(
            twins=len(z),
            twinOwn=avg(z.net),
            twinNet=avg(z.twin),
            twinDiff=avg(z.net - z.twin),
            overlap=len(diff),
            delta=avg(diff),
        )
    return extra


def csv(frame, name):
    frame.to_csv(
        HERE / (name + ".csv.gz"),
        index=False,
        compression={"method": "gzip", "mtime": 0},
    )


def main():
    assert lib.CUT <= pd.Timestamp("2023-11-01") and lib.H == 10
    m = lib.Market()
    assert m.days[-1] < lib.CUT
    z, stats = arrange(m)
    print(stats, flush=True)
    csv(z, "selection")
    v, s = base.raw_tape(m)
    e, ctrl = lib.prior.extra(m, base.price(m, z, v, s), z, v, s)
    e = assign(e.drop(columns=["other", *lib.prior.RULES]))
    print(e[TESTS].sum(), flush=True)
    csv(e, "events")
    csv(ctrl, "peers")
    c = twins(m, e, z, v, s)
    del v, s
    f = follow(e)
    csv(c, "twins")
    csv(f, "follow")
    ref = lib.l182.matrix(m, "ref_close")
    op = lib.l182.matrix(m, "open")
    results = {k: base.evaluate(m, e[e[k]]) for k in TESTS}
    orders, curves = {}, {}
    for k, p in lib.holm({k: r["p"] for k, r in results.items()}).items():
        x = e[e[k]]
        r = results[k]
        r.update(holm=p, checks=diagnostic(x, e, c, f), audit=lib.describe(x, m))
        orders[k], curves[k], r["account"] = lib.account(m, x, ref, op)
        for name, delay, slip in [("base", 0, 1), ("delay", 1, 1), ("double", 0, 2)]:
            sim = lib.simulate(m, x, ref, op, delay, slip)
            if name == "base":
                assert (
                    abs(sim["nav"] - r["account"]["nav"]) < 1e-6
                    and sim["counts"] == r["account"]["counts"]
                )
            else:
                r[name] = sim
        r["watch"] = bool(
            r["screen"]
            and p <= 0.05
            and all(
                r[a]["nav"] > 1e6 and not r[a]["end_positions"]
                for a in ["account", "delay"]
            )
        )
        print(
            k,
            r["matched"],
            r["dates"],
            r["net"],
            r["account"]["net_profit"],
            r["watch"],
            flush=True,
        )
    csv(pd.concat(orders, names=["rule", "no"]).reset_index(), "orders")
    csv(pd.concat(curves, names=["rule", "date"]).reset_index(), "curves")
    (HERE / "results.json").write_text(
        json.dumps(
            {
                "hash": digest(),
                "stats": stats,
                "last": str(m.days[m.last].date()),
                "tests": results,
            },
            allow_nan=False,
            default=float,
            indent=2,
        )
        + "\n"
    )


if __name__ == "__main__":
    main()
