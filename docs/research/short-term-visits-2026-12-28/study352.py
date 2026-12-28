"""Trade after a full session. Earnings briefing records."""

import gzip
import json
import sys
from collections import Counter
from hashlib import sha256
from pathlib import Path

import pandas as pd
from source352 import HERE

sys.path.insert(0, str(HERE.parent / "short-term-merger-vote-2026-12-28"))
import study345 as prev

lib, base = prev.lib, prev.base
TESTS = ["E", "ES", "EW", "EV", "EF", "ED"]


def digest():
    paths = [
        HERE / f for f in ["PLAN.md", "briefings.csv.gz", "source352.py", "study352.py"]
    ] + [Path(prev.__file__)]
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


def select(z):
    z = z[
        z.code.str.startswith(("00", "30", "60", "68"))
        & z.is_source.eq(1)
        & z.way.str.contains("业绩说明会", na=False)
    ].copy()
    z = z[
        z.survey_start.le(z.ann_date)
        & (z.survey_end.isna() | z.survey_end.between(z.survey_start, z.ann_date))
    ]
    return z.rename(columns={"ann_date": "date", "way": "title"})


def dedup(z):
    return (
        z.sort_values(["t", "code", "date", "survey_start", "title"], kind="stable")
        .drop_duplicates(["t", "code"])
        .reset_index(drop=True)
    )


def prepare(m):
    raw = pd.read_csv(
        HERE / "briefings.csv.gz",
        dtype={"code": str},
        parse_dates=["ann_date", "survey_start", "survey_end"],
    )
    assert (
        raw.ann_date.between("2014-01-01", "2023-07-31").all()
        and raw.survey_start.lt("2023-08-01").all()
    )
    z = select(raw)
    z["t"] = m.days.searchsorted(z.date)
    z["j"] = m.codes.get_indexer(z.code)
    stats = {"total": len(raw), "selected": len(z), "absent": int(z.j.lt(0).sum())}
    z = dedup(z[z.j >= 0])
    z["day"] = m.days[z.t]
    z["buy"] = m.days[z.t + 1]
    z["weekend"] = z.day != z.date
    z["lag"] = (z.date - z.survey_start).dt.days
    z["id"] = "E" + z.day.dt.strftime("%Y%m%d") + z.code
    assert (
        (z.day >= z.date).all()
        and (m.days[z.t - 1] < z.date).all()
        and z.t.max() + 32 <= m.last
        and z.id.is_unique
    )
    stats.update(
        distinct=len(z),
        same=int(z.lag.eq(0).sum()),
        byYear=Counter(z.date.dt.year.astype(str)),
        lagMedian=z.lag.median(),
        lag95=z.lag.quantile(0.95),
    )
    return z, stats


def assign(e):
    z = e.drop(columns=["other", *lib.prior.RULES]).copy()
    z["E"] = True
    z["ES"] = z.relative > 0
    z["EW"] = z.relative <= 0
    z["EV"] = z.prior_valid & z.priorV
    z["EF"] = z.lag == 0
    z["ED"] = z.lag > 0
    return z


def paired(e):
    g = e[e.prior_valid].dropna(subset=base.REFS)
    x = g.groupby(["day", "EV"])[["net", "industry"]].mean().unstack().dropna()
    d = x.xs(True, axis=1, level=1) - x.xs(False, axis=1, level=1)
    return {
        key: dict(days=len(q), **{k: base.avg(q[k]) for k in d})
        for key, q in [
            ("all", d),
            ("early", d[d.index.year < 2021]),
            ("late", d[d.index.year >= 2021]),
        ]
    }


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
