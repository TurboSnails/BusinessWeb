"""L-320. Only observable events and volumes are used in entry rules."""

import json
import sys
from hashlib import sha256

import numpy as np
import pandas as pd
from source320 import HERE, KINDS, events, source

PREV = HERE.parent / "short-term-preview-2026-12-27"
sys.path.insert(0, str(PREV))
# isort: split
import preview295 as lib

base = lib.base
TESTS = [k + s for k in KINDS for s in ("", "D", "V")]


def digest():
    files = [
        HERE / name
        for name in (
            "PLAN.md",
            "CHECK.md",
            "source320.py",
            "fetch320.py",
            "stock.json.gz",
            "option.json.gz",
            "study320.py",
        )
    ] + [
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


def assign(e, m, v):
    t, j = e.t.to_numpy(), e.j.to_numpy()
    early = m.c[t - 21, j]
    ok = np.isfinite(v[t - 21, j]) & (early > 0)
    e["prior20"] = m.c[t - 1, j] / np.where(ok, early, np.nan) - 1
    down = e.prior20.le(-0.10 + 1e-12)

    for k in KINDS:
        e[k] = e.kind.eq(k)
        e[k + "D"] = e[k] & down
        e[k + "V"] = e[k] & e.V
    return e


def describe(key, x, e):
    y = x.dropna(subset=base.REFS)
    top = y.groupby("code").size().sort_values(ascending=False, kind="stable")
    others = y[~y.code.isin(top.index[:3])]
    result = {
        "top": top.head(3).to_dict(),
        "exTop3": base.avg(others.groupby("day").net.mean()),
        "relative": y.groupby("day").relative.mean().mean(),
    }
    if len(key) > 1:
        comp = e[e[key[0]] & ~e[key]].dropna(subset=base.REFS)
        delta = (y.groupby("day").net.mean() - comp.groupby("day").net.mean()).dropna()
        result.update(common=len(delta), delta=base.avg(delta))
    return result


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
    stats["mixedPool"] = int(e.mixed.sum())
    e = assign(e[~e.mixed].drop(columns=["other", *lib.prior.RULES]).copy(), m, v)
    original = {}
    for k in TESTS:
        candidates = e[e[k]].dropna(subset=base.REFS)
        d = candidates.groupby("day")[["net", *base.REFS]].mean()
        original[k] = {"n": len(candidates), "days": len(d), **d.mean().to_dict()}
    stats["original"] = original
    stats["rejectedPool"] = e.loc[e.rejected, "id"].tolist()
    e = e[~e.rejected].copy()
    ctrl = ctrl[ctrl.id.isin(e.id)]
    print(e[TESTS].sum(), flush=True)
    csv(e, "events")
    csv(ctrl, "peers")
    del v, s
    ref = lib.l182.matrix(m, "ref_close")
    op = lib.l182.matrix(m, "open")
    results = {k: base.evaluate(m, e[e[k]]) for k in TESTS}
    orders, curves = {}, {}
    for k, p in lib.holm({k: r["p"] for k, r in results.items()}).items():
        x = e[e[k]]
        r = results[k]
        r.update(holm=p, checks=describe(k, x, e), audit=lib.describe(x, m))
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
