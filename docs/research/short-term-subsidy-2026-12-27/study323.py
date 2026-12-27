"""Frozen A-share subsidy title study. Inference is at the signal-date level."""

import json
import sys
from hashlib import sha256

import pandas as pd
from source323 import HERE, KINDS, events, source

PREV = HERE.parent / "short-term-grants-2026-12-27"
sys.path.insert(0, str(PREV))
# isort: split
from study320 import base, lib

TESTS = [k + s for k in KINDS for s in ("", "V")]


def digest():
    files = [
        HERE / f
        for f in (
            "PLAN.md",
            "fetch323.py",
            "source323.py",
            "study323.py",
            "subsidy.json.gz",
        )
    ]
    files += [
        PREV / "study320.py",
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


def arrange(m):
    raw, stats = source()
    z = events(raw, m.days)
    stats["distinct"] = len(z)
    z["j"] = m.codes.get_indexer(z.code)
    stats["absent"] = int((z.j < 0).sum())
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


def delta(a, b):
    d = (a.groupby("day").net.mean() - b.groupby("day").net.mean()).dropna()
    return {"days": len(d), "difference": float(d.mean()) if len(d) else None}


def compare(e):
    y = e.dropna(subset=base.REFS)
    return {
        a + "-" + b: delta(y[y.kind.isin(list(a))], y[y.kind.isin(list(b))])
        for a, b in [
            ("AC", "BD"),
            ("AB", "CD"),
            ("A", "B"),
            ("C", "D"),
            ("A", "C"),
            ("B", "D"),
        ]
    }


def describe(e, key):
    y = e.dropna(subset=base.REFS)
    x = y[y[key]]
    dec = x.day.dt.month == 12
    info = {
        "noDec": base.avg(x[~dec].groupby("day").net.mean()),
        "inDec": int(dec.sum()),
        "nCodes": x.code.nunique(),
    }
    if key.endswith("V"):
        info["vsRest"] = delta(x, y[y[key[0]] & ~y.V])
    return info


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
    z, stats = arrange(m)
    print(stats, flush=True)
    csv(z, "selection")
    v, s = base.raw_tape(m)
    e, ctrl = lib.prior.extra(m, base.price(m, z, v, s), z, v, s)
    stats["mixedPool"] = int(e.mixed.sum())
    e = e[~e.mixed].drop(columns=["other", *lib.prior.RULES]).copy()
    for k in KINDS:
        e[k] = e.kind.eq(k)
        e[k + "V"] = e[k] & e.V
    csv(e, "events")
    csv(ctrl[ctrl.id.isin(e.id)], "peers")
    print(e[TESTS].sum(), flush=True)
    stats["sameDay"] = compare(e)
    del v, s
    ref = lib.l182.matrix(m, "ref_close")
    op = lib.l182.matrix(m, "open")
    results = {k: base.evaluate(m, e[e[k]]) for k in TESTS}
    orders, curves = {}, {}
    for k, p in lib.holm({k: r["p"] for k, r in results.items()}).items():
        x = e[e[k]]
        r = results[k]
        r.update(holm=p, checks=describe(e, k), audit=lib.describe(x, m))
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
