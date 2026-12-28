"""Trade after a full session. Employee stock ownership plan progress reports."""

import gzip
import json
import sys
from collections import Counter
from hashlib import sha256
from pathlib import Path

import pandas as pd
from labels376 import HERE

sys.path.insert(0, str(HERE.parent / "short-term-visits-2026-12-28"))
import study352 as prev

lib, base = prev.lib, prev.base
TESTS = ["Z", "B", "ZV", "BV"]


def digest():
    paths = [
        HERE / f
        for f in [
            "PLAN.md",
            "RULES.md",
            "notices.csv.gz",
            "labels.csv.gz",
            "text376.py",
            "labels376.py",
            "study376.py",
        ]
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


def select(raw):
    unique = ~raw.duplicated(["code", "t"], keep=False)
    return raw[
        unique
        & raw.cls.isin(["Z", "B"])
        & raw.code.str.fullmatch(r"(?:00|30|60|68)\d{4}")
    ].copy()


def prepare(m):
    raw = pd.read_csv(
        HERE / "labels.csv.gz",
        dtype={"code": str, "ann_id": str},
        parse_dates=["date", "ann_date"],
    )
    assert (
        len(raw) == raw.ann_id.nunique() == 2193
        and raw.date.between("2015-01-01", "2023-07-31").all()
    )
    raw["t"] = m.days.searchsorted(raw.date)
    z = select(raw)
    z["j"] = m.codes.get_indexer(z.code)
    stats = {
        "total": len(raw),
        "labels": Counter(raw.reason),
        "selected": len(z),
        "absent": int(z.j.lt(0).sum()),
        "later": int(raw.date.gt(raw.ann_date).sum()),
        "multi": int(raw.duplicated(["code", "t"], keep=False).sum()),
    }
    z = z[z.j >= 0].sort_values(["t", "code"]).reset_index(drop=True)
    z["day"] = m.days[z.t]
    z["buy"] = m.days[z.t + 1]
    z["weekend"] = z.day != z.date
    z["id"] = "P" + z.ann_id
    assert (
        (z.day >= z.date).all()
        and (m.days[z.t - 1] < z.date).all()
        and z.t.max() + 32 <= m.last
        and z.id.is_unique
    )
    stats.update(
        distinct=len(z),
        byYear=Counter(z.date.dt.year.astype(str)),
        counts=Counter(z.cls),
    )
    return z, stats


def assign(e):
    z = e.drop(columns=["other", *lib.prior.RULES]).copy()
    for k in ("Z", "B"):
        z[k] = z.cls.eq(k)
        z[k + "V"] = z[k] & z.prior_valid & z.priorV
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
