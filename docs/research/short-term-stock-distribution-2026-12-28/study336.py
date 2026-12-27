"""Early share and dividend distribution proposals from CNINFO."""

import json
from hashlib import sha256

import pandas as pd
from eligible336 import HERE, base, lib, prepare
from fetch336 import KEYS

TESTS = ["P", "PC", "PV", "PN", "L", "LV"]


def digest():
    files = [
        HERE / f
        for f in [
            "PLAN.md",
            "classify336.py",
            "docs336.py",
            "docs.json",
            "labels.json",
            "source336.py",
            "fetch336.py",
            "eligible336.py",
            "study336.py",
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


def assign(e):
    for k in "PL":
        e[k] = e.kind.str.startswith(k)

        e[k + "V"] = e[k] & e.V
    e["PC"] = e.kind.eq("PC")
    e["PN"] = e.kind.eq("PN")
    return e


def describe(e, key):
    x = e[e[key]].dropna(subset=base.REFS)
    recent = x[x.day >= "2018-11-23"].groupby("day").mean(numeric_only=True)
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
    a = z.sort_values("digest").groupby("kind").head(10)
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
    e, ctrl = lib.prior.extra(m, base.price(m, z, v, s), z, v, s)
    stats["mixedPool"] = int(e.mixed.sum())
    e = e[~e.mixed].drop(columns=["other", *lib.prior.RULES]).copy()
    del v, s
    ref = lib.l182.matrix(m, "ref_close")
    op = lib.l182.matrix(m, "open")
    e = assign(e)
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
    csv(ctrl[ctrl.id.isin(e.id)], "peers")
    print(e[TESTS].sum(), flush=True)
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
