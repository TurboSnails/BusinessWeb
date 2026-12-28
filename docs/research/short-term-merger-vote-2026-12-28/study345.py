"""Public merger votes. Trade only after a complete reaction session."""

import gzip
import json
import sys
from hashlib import sha256

import numpy as np
import pandas as pd
from vote345 import HERE, titles

sys.path.insert(0, str(HERE.parent / "short-term-preview-2026-12-27"))
import preview295 as lib

base = lib.base
TESTS = ["A", "U", "C", "F", "AV", "FR"]


def digest():
    inputs = [
        HERE / p
        for p in [
            "PLAN.md",
            "vote345.py",
            "fetch345.py",
            "study345.py",
            "brief.json.gz",
            "long.json.gz",
            "docs.json.gz",
        ]
    ]
    inputs += [
        lib.HERE / "preview295.py",
        lib.PRIOR / "study218.py",
        HERE.parent / "short-term-stake-block-2026-12-25/study216.py",
        sys.modules["stake215"].__file__,
        base.HERE / "l185.py",
        base.BASE / "l171.py",
        base.EARLIER / "scan.py",
        base.EARLIER / "account.py",
        base.VOL / "l173.py",
        base.OLD / "engine.py",
    ]
    from pathlib import Path

    return sha256(b"".join(Path(p).read_bytes() for p in inputs)).hexdigest()


def source():
    rows, stats = titles()
    docs = json.loads(gzip.decompress((HERE / "docs.json.gz").read_bytes()))
    assert len(rows) == len(docs) and all(
        all(q[k] == v for k, v in r.items()) for q, r in zip(docs, rows, strict=True)
    )
    panel = pd.DataFrame(docs)
    stats.update(candidates=len(docs), kinds=panel.kind.value_counts().to_dict())
    return panel[panel.kind.isin(["U", "C", "F", "G"])].copy(), stats


def dedup(z):
    ok = z.groupby(["code", "t"]).kind.transform("nunique") == 1
    return (
        z[ok]
        .sort_values(["t", "code", "date", "id"])
        .drop_duplicates(["t", "code"])
        .reset_index(drop=True)
    )


def prepare(m, v):
    z, stats = source()
    z["date"] = pd.to_datetime(z.date)
    z["j"] = m.codes.get_indexer(z.code)
    stats["noCode"] = int((z.j < 0).sum())
    z = z[z.j >= 0].copy()
    z["start"] = m.days.searchsorted(z.date)
    z["weekend"] = m.days[z.start] != z.date
    live = np.isfinite(
        v[z.start.to_numpy()[:, None] + np.arange(11), z.j.to_numpy()[:, None]]
    )
    stats["noSession"] = int((~live.any(axis=1)).sum())
    z["wait"] = np.where(live.any(axis=1), live.argmax(axis=1), -1)
    z = z[z.wait >= 0].copy()
    z["t"] = z.start + z.wait
    stats["duplicates"] = len(z) - len(dedup(z))
    z = dedup(z)
    z["day"] = m.days[z.t]
    z["buy"] = m.days[z.t + 1]
    z["midnight"] = z.stamp.str[11:19] == "00:00:00"
    z["pathGap"] = (
        pd.to_datetime(z.path.str.split("/").str[1]) - pd.to_datetime(z.stamp.str[:10])
    ).dt.days
    assert (
        (z.day >= z.date).all()
        and (m.days[z.start - 1] < z.date).all()
        and z.t.max() + 32 <= m.last
    )
    return z, stats


def flags(e):
    e["A"] = e.kind.isin(["U", "C", "G"])
    for k in ["U", "C", "F"]:
        e[k] = e.kind.eq(k)
    e["AV"] = e.A & e.V
    e["FR"] = e.F & (e.intra > 0)
    return e


def price(m, z, v, sgn):
    # Keep lagged dates for the whole universe. A long halt does not count as a price.
    last = np.full(len(m.codes), -1, dtype=int)
    frames = []
    groups = {t: g for t, g in z.groupby("t")}
    for t in range(z.t.max() + 1):
        live = np.isfinite(v[t])
        if t in groups:
            g = groups[t]
            ids = np.flatnonzero(m.pool[t] & live & (last >= 0))
            x = g[g.j.isin(ids)].copy()
            if not x.empty:
                pc = m.c[last[ids], ids]
                assert np.isfinite(pc).all() and (pc > 0).all()
                ret = m.c[t, ids] / pc - 1
                amt = m.amt[t, ids] / m.adv[t, ids]

                def rank(a):
                    return (
                        np.argsort(np.argsort(a, kind="stable"), kind="stable")
                        * 5
                        // len(a)
                    )

                labels = [m.group[t, ids], m.ind[t, ids], 5 * rank(ret) + rank(amt)]
                j = x.j.to_numpy()
                local = np.searchsorted(ids, j)
                other = ~np.isin(ids, g.j)
                assert (last[j] < x.start.to_numpy()).all()
                x["prev"] = m.days[last[j]]
                x["halt"] = t - last[j] - 1
                x["ret"] = ret[local]
                x["gap"] = m.o[t, j] / pc[local] - 1
                x["intra"] = m.c[t, j] / m.o[t, j] - 1
                x["overnight"] = np.where(
                    np.isfinite(v[t + 1, j]), m.o[t + 1, j] / m.c[t, j] - 1, np.nan
                )
                x["split"] = m.explore[j]
                x["V"] = [
                    bool(base.pattern(m, v, sgn, p, np.array([i]))[1][0])
                    for p, i in zip(last[j], j, strict=True)
                ]
                for delay in (0, 1):
                    k = t + delay
                    gross, net, stress, status = m.legs(k, ids, k + 11)
                    assert (
                        np.isfinite(gross + net + stress).all()
                        and not (status == 3).any()
                    )
                    if delay:
                        x["late_net"] = net[local]
                    else:
                        for key, y in zip(
                            ["gross", "net", "stress", "status"],
                            [gross, net, stress, status],
                            strict=True,
                        ):
                            x[key] = y[local]
                    for name, label in zip(base.REFS, labels, strict=True):
                        control = base.benchmark(label, other, gross)
                        if delay:
                            x[name + "_late"] = (net - control)[local]
                        else:
                            x[name] = (net - control)[local]
                            x[name + "_both"] = (
                                net - base.benchmark(label, other, net)
                            )[local]
                            x[name + "_double"] = (stress - control)[local]
                            x[name + "_zero"] = (
                                np.where(status == 2, -1, net)
                                - base.benchmark(
                                    label, other, np.where(status == 2, -1, gross)
                                )
                            )[local]
                frames.append(x)
        last[live] = t
    return flags(pd.concat(frames, ignore_index=True))


def describe(e, key):
    x = e[e[key]].dropna(subset=base.REFS)
    d = x.groupby("day").mean(numeric_only=True)

    def means(z):
        return {c: base.avg(z[c].dropna()) for c in ["net", *base.REFS]}

    return {
        "recent": means(d[d.index.year >= 2020]),
        "no2015": means(d[d.index.year != 2015]),
        "reaction": {
            k: base.avg(d[k].dropna()) for k in ["gap", "ret", "intra", "overnight"]
        },
        "dropTwo": base.avg(d.net.sort_values().iloc[:-2]),
        "halted": int((x.halt > 0).sum()),
        "t0Delayed": int((x.wait > 0).sum()),
        "filled": int((x.status != 1).sum()),
    }


def csv(df, name):
    df.to_csv(
        HERE / (name + ".csv.gz"),
        index=False,
        compression={"method": "gzip", "mtime": 0},
    )


def main():
    assert lib.CUT <= pd.Timestamp("2023-11-01") and lib.H == 10
    m = lib.Market()
    assert m.days[-1] < lib.CUT
    v, sgn = base.raw_tape(m)
    z, stats = prepare(m, v)
    stats["distinct"] = len(z)
    print(stats, flush=True)
    csv(z, "selection")
    e = price(m, z, v, sgn)
    del v, sgn
    stats["inPool"] = len(e)
    ref = lib.l182.matrix(m, "ref_close")
    op = lib.l182.matrix(m, "open")
    t, j = e.t.to_numpy(), e.j.to_numpy()
    e["closing"] = lib.l182.matrix(m, "close")[t, j]
    e["ontime"] = e.status.eq(0) & (m.next_sell[t + 11, j] == t + 11)
    stats.update(
        midnight=int(e.midnight.sum()),
        differentPath=int(e.pathGap.ne(0).sum()),
        weekend=int(e.weekend.sum()),
    )
    csv(e, "events")
    print(e[TESTS].sum(), flush=True)
    results = {k: base.evaluate(m, e[e[k]]) for k in TESTS}
    orders, curves = {}, {}
    for k, p in lib.holm({k: r["p"] for k, r in results.items()}).items():
        x = e[e[k]]
        r = results[k]
        r.update(holm=p, checks=describe(e, k))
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
            and all((r["checks"]["recent"][ref] or 0) > 0 for ref in base.REFS)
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
