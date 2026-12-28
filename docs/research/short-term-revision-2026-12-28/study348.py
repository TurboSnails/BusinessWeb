"""Trade after a full session. No later earnings in the signal path."""

import gzip
import json
import sys
from collections import Counter
from hashlib import sha256
from pathlib import Path

import pandas as pd
from classify348 import HERE, source

sys.path.insert(0, str(HERE.parent / "short-term-merger-vote-2026-12-28"))
import study345 as prev

lib, base = prev.lib, prev.base
TESTS = ["U", "D", "US", "UW", "DS", "DW", "UV", "DV"]


def digest():
    paths = [
        HERE / f
        for f in [
            "PLAN.md",
            "revision.json.gz",
            "fetch348.py",
            "docs348.py",
            "docs.json.gz",
            "classify348.py",
            "classified.json.gz",
            "repair348.py",
            "corrected.json.gz",
            "study348.py",
        ]
    ]
    paths += [
        lib.HERE / "preview295.py",
        lib.PRIOR / "study218.py",
        HERE.parent / "short-term-stake-block-2026-12-25/study216.py",
        Path(sys.modules["stake215"].__file__),
        Path(lib.l182.__file__),
        base.HERE / "l185.py",
        base.BASE / "l171.py",
        base.EARLIER / "scan.py",
        base.EARLIER / "account.py",
        base.VOL / "l173.py",
        base.OLD / "engine.py",
    ]
    return sha256(b"".join(p.read_bytes() for p in paths)).hexdigest()


def dedup(z):
    z = z.copy()
    z["known"] = z.kind.isin(["up", "down"])
    z["conflict"] = (
        z.kind.where(z.known).groupby([z.code, z.t]).transform("nunique").gt(1)
    )
    return (
        z.sort_values(
            ["t", "code", "known", "date", "id"],
            ascending=[True, True, False, True, True],
        )
        .drop_duplicates(["t", "code"])
        .reset_index(drop=True)
    )


def prepare(m):
    docs, stats = source()
    rows = json.loads(gzip.decompress((HERE / "corrected.json.gz").read_bytes()))
    assert len(rows) == len(docs) and all(
        all(r[k] == d[k] for k in r) for r, d in zip(docs, rows, strict=True)
    )
    z = pd.DataFrame(rows)
    stats.update(
        total=len(z),
        kinds=Counter(z.kind),
        byYear=pd.crosstab(z.date.str[:4], z.kind).to_dict("index"),
    )
    z["date"] = pd.to_datetime(z.date)
    z["t"] = m.days.searchsorted(z.date)
    z["j"] = m.codes.get_indexer(z.code)
    stats["absent"] = int(z.j.lt(0).sum())
    z = dedup(z[z.j >= 0])
    z["day"] = m.days[z.t]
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
    stats.update(
        conflicts=int(z.conflict.sum()),
        distinct=len(z),
        directions=Counter(z.loc[z.known & ~z.conflict, "kind"]),
    )
    return z, stats


def assign(e):
    z = e[e.known & ~e.conflict].drop(columns=["other", *lib.prior.RULES]).copy()
    assert len(z) and set(z.kind) == {"up", "down"}
    for k, name in [("U", "up"), ("D", "down")]:
        flag = z.kind == name
        z[k] = flag
        z[k + "S"] = flag & (z.relative > 0)
        z[k + "W"] = flag & (z.relative <= 0)
        z[k + "V"] = flag & z.prior_valid & z.priorV
    return z


def extra(g):
    y = g.dropna(subset=base.REFS)
    byday = y.groupby("day").net.agg(["size", "mean"])
    d = byday["mean"]
    out = {
        "n": len(y),
        "dates": len(d),
        "best": base.avg(d.nlargest(1)),
        "drop1": base.avg(d.sort_values().iloc[:-1]),
        "drop10": base.avg(d.sort_values().iloc[:-10]),
        "eventAvg": base.avg(y.net),
        "maxDay": int(byday["size"].max()) if len(d) else 0,
        "preV": int(y.prior_valid.sum()),
        "blocked": int(y.status.eq(1).sum()),
        "stuck": int(y.status.eq(2).sum()),
    }
    return out


def csv(frame, name):
    (HERE / (name + ".csv.gz")).write_bytes(
        gzip.compress(frame.to_csv(index=False).encode(), mtime=0)
    )


def main():
    assert lib.CUT <= pd.Timestamp("2023-11-01") and lib.H == 10
    m = lib.Market()
    assert m.days[-1] < lib.CUT
    z, stats = prepare(m)
    csv(z, "selection")
    v, s = base.raw_tape(m)
    pool = z[z.t.isin(z.loc[z.known & ~z.conflict, "t"])]
    prices = base.price(m, pool, v, s)
    eligible = prices[prices.known & ~prices.conflict].copy()
    trades, ctrl = lib.prior.extra(m, eligible, pool, v, s)
    e = assign(trades)
    assert e.id.is_unique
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
        r.update(holm=p, checks=extra(x), audit=lib.describe(x, m))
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
                for a in ("account", "delay")
            )
        )
        print(
            k,
            r["matched"],
            r["dates"],
            r.get("net"),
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
