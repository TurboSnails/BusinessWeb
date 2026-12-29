"""Short-horizon fund company revisits using announcement dates only."""

import gzip
import json
import sys
from hashlib import sha256
from pathlib import Path

import pandas as pd
from source387 import HERE

sys.path.insert(0, str(HERE.parent / "short-term-visits-2026-12-28"))
import study352 as parent

base, lib = parent.base, parent.lib
TESTS = ["R", "G", "N", "S", "RV", "NV"]
extra = parent.extra


def digest():
    paths = [
        HERE / f
        for f in [
            "PLAN.md",
            "source387.py",
            "study387.py",
            "visits.csv.gz",
            "source.json",
        ]
    ] + [
        Path(parent.__file__),
        Path(parent.prev.__file__),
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


def flag(z):
    # Eligible records have at most five days between start and announcement.
    # Matching on an end at least seven days back guarantees prior disclosure.
    assert (z.ann_date - z.end).dt.days.between(0, 5).all()
    k = ["code", "fund"]
    left = z.assign(boundary=z.survey_start - pd.offsets.Day(7)).sort_values("boundary")
    right = (
        z[k + ["end", "ann_date"]]
        .rename(columns={"end": "last", "ann_date": "known"})
        .sort_values("last")
    )
    y = pd.merge_asof(left, right, by=k, left_on="boundary", right_on="last")
    y["repeat"] = (y.survey_start - y["last"]).dt.days.between(7, 90) & (
        y.known < y.survey_start
    )
    return y


def group(y, days):
    y = y[y.ann_date >= "2015-01-01"].copy()
    y["t"] = days.searchsorted(y.ann_date)
    y["hit"] = y.fund.where(y.repeat)
    y = y.sort_values(
        ["t", "code", "ann_date", "survey_start", "fund"],
        ascending=[True, True, False, False, True],
    )
    return y.groupby(["t", "code"], as_index=False).agg(
        date=("ann_date", "first"),
        survey_start=("survey_start", "first"),
        funds=("fund", "nunique"),
        revisits=("hit", "nunique"),
        revised=("revised", "max"),
        partial=("partial", "max"),
    )


def prepare(m):
    z = pd.read_csv(
        HERE / "visits.csv.gz",
        dtype={"code": str},
        parse_dates=["survey_start", "end", "ann_date"],
    )
    assert z.ann_date.between("2014-01-01", "2023-07-31").all()
    y = group(flag(z), m.days)
    y["j"] = m.codes.get_indexer(y.code)
    stats = json.loads((HERE / "source.json").read_text())
    stats.update(
        distinct=len(y),
        absent=int((y.j < 0).sum()),
        revisits=int((y.revisits > 0).sum()),
        revisedEvents=int(y.revised.sum()),
    )
    y = y[y.j >= 0].copy()
    y["day"] = m.days[y.t]
    y["weekend"] = y.day != y.date
    y["title"] = "基金公司调研记录"
    y["buy"] = m.days[y.t + 1]
    y["id"] = "F" + y.day.dt.strftime("%Y%m%d") + y.code
    assert (
        y.id.is_unique
        and (y.day >= y.date).all()
        and (m.days[y.t - 1] < y.date).all()
        and y.t.max() + 32 <= m.last
    )
    print(stats, flush=True)
    return y, stats


def assign(trades):
    a = trades.drop(columns=["other", *lib.prior.RULES]).copy()
    a["R"] = a.revisits > 0
    a["G"] = a.revisits >= 3
    a["N"] = ~a.R
    a["S"] = a.R & (a.relative > 0)
    a["RV"] = a.R & a.prior_valid & a.priorV
    a["NV"] = a.N & a.prior_valid & a.priorV
    return a


def compare(g, key, band=False):
    fields = ["day"] + (["band"] if band else [])
    by = (
        g.groupby(fields + [key], observed=True)[["net", "industry"]]
        .mean()
        .unstack()
        .dropna()
    )
    d = by.xs(True, axis=1, level=1) - by.xs(False, axis=1, level=1)
    if band:
        d = d.groupby(level="day").mean()
    return {
        k: {"days": len(v), "net": base.avg(v.net), "industry": base.avg(v.industry)}
        for k, v in [
            ("all", d),
            ("early", d[d.index.year < 2021]),
            ("late", d[d.index.year >= 2021]),
        ]
    }


def paired(e):
    g = e.dropna(subset=base.REFS).copy()
    g["band"] = pd.cut(g.funds, [0, 1, 4, 9, float("inf")])
    return {
        "repeat": compare(g, "R"),
        "band": compare(g, "R", True),
        "pattern": compare(g[g.R & g.prior_valid], "RV"),
    }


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
    prices = base.price(m, z, v, s)
    trades, ctrl = lib.prior.extra(m, prices, z, v, s)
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
        r.update(holm=p, checks=extra(x), audit=lib.prior.summary(x, m.days))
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
                "paired": paired(e),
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
