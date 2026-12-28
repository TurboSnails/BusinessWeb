"""Abnormal trading notices from CNINFO."""

import json
import sys
from hashlib import sha256

import numpy as np
import pandas as pd
from fetch342 import KEYS
from source342 import HERE, events, source

sys.path.insert(0, str(HERE.parent / "short-term-preview-2026-12-27"))
import preview295 as lib

base = lib.base
EPS = 1e-10
TESTS = ["D", "U", "DP", "UP", "DN", "UN", "DV", "UV"]


def digest():
    files = [
        HERE / f
        for f in [
            "PLAN.md",
            "source342.py",
            "fetch342.py",
            "matching342.py",
            "study342.py",
            *(k + ".json.gz" for k in KEYS),
        ]
    ]
    files += [
        lib.HERE / "preview295.py",
        lib.PRIOR / "study218.py",
        HERE.parent / "short-term-stake-block-2026-12-25/study216.py",
        base.HERE / "l185.py",
        base.EARLIER / "scan.py",
        base.EARLIER / "account.py",
        base.VOL / "l173.py",
        base.OLD / "engine.py",
    ]
    return sha256(b"".join(f.read_bytes() for f in files)).hexdigest()


def prepare(m):
    raw, stats = source()
    z = events(raw, m.days)
    stats["distinct"] = len(z)
    z["j"] = m.codes.get_indexer(z.code)
    z = z[z.j >= 0].copy()
    z["buy"] = m.days[z.t + 1]
    z["weekend"] = z.date != z.day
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
    e["kind"] = np.select(
        [e.before <= -0.10 + EPS, e.before >= 0.10 - EPS], ["D", "U"], default="omit"
    )
    for k in "DU":
        e[k] = e.kind.eq(k)
        e[k + "P"] = e[k] & (e.ret > EPS)
        e[k + "N"] = e[k] & (e.ret <= EPS)
        e[k + "V"] = e[k] & e.V
    return e[e.kind != "omit"].copy()


def describe(e, key):
    x = e[e[key]].dropna(subset=base.REFS)
    recent = x[x.day.dt.year >= 2020].groupby("day").mean(numeric_only=True)
    return {
        "recent": {
            "days": len(recent),
            **{col: base.avg(recent[col]) for col in ["net", *base.REFS]},
        },
        "t0": base.avg(x.groupby("day").ret.mean()),
        "gap": base.avg(x.groupby("day").overnight.mean().dropna()),
        "filled": int((x.status != 1).sum()),
        "dropTwo": base.avg(x.groupby("day").net.mean().sort_values().iloc[:-2]),
        "nVolume": int(x.V.sum()),
    }


def inspect(e):
    z = e.assign(digest=e.id.map(lambda v: sha256(v.encode()).hexdigest()))
    a = z.sort_values("digest").groupby("kind").head(15)
    a.sort_values(["kind", "digest"])[
        ["id", "kind", "code", "path", "title", "date"]
    ].to_csv(HERE / "sample.csv", index=False)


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
    z, stats = prepare(m)
    print(stats, flush=True)
    csv(z, "selection")
    v, s = base.raw_tape(m)
    e = base.price(m, z, v, s).drop(columns=["D", "U", "P0", "Q"])
    stats["inPool"] = len(e)
    t, j = e.t.to_numpy(), e.j.to_numpy()
    good = np.isfinite(v[t[:, None] - np.arange(1, 5), j[:, None]]).all(axis=1)
    e = e[good].copy()
    stats["live4"] = len(e)
    t, j = t[good], j[good]
    e["before"] = m.c[t - 1, j] / m.c[t - 4, j] - 1
    e["ret"] = m.c[t, j] / m.c[t - 1, j] - 1
    e["overnight"] = m.o[t + 1, j] / m.c[t, j] - 1
    e = assign(e)
    from matching342 import contrast

    e = contrast(m, e, z, v, base.REFS)
    del v, s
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
    inspect(e)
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
