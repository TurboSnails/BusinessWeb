"""Reproduce L-295 trade, control and account conventions for L-299 annual inquiries."""

import json
import sys
from hashlib import sha256

import pandas as pd

from titles299 import HERE, source

PREV = HERE.parent / "short-term-preview-2026-12-27"
sys.path.insert(0, str(PREV))
# isort: split
import preview295 as lib

base = lib.base
TESTS = ["R", "R0", "R1", "R2", "RS", "RW", "D1", "D2"]


def digest():
    paths = [
        HERE / k
        for k in (
            "PLAN.md",
            "pages.json.gz",
            "reply299.py",
            "titles299.py",
            "fetch299.py",
        )
    ] + [
        PREV / "preview295.py",
        PREV / "fetch295.py",
        lib.PRIOR / "study218.py",
        HERE.parent / "short-term-stake-block-2026-12-25/study216.py",
        base.HERE / "l185.py",
        base.EARLIER / "scan.py",
        base.OLD / "engine.py",
    ]
    return sha256(b"".join(x.read_bytes() for x in paths)).hexdigest()


def arrange(m):
    records, stats = source()
    z = pd.DataFrame(records)
    z["date"] = pd.to_datetime(z.stamp.str[:10])
    z["year"] = z.date.dt.year
    z["t"] = m.days.searchsorted(z.date)
    z["j"] = m.codes.get_indexer(z.code)
    stats["absent"] = int((z.j < 0).sum())
    z = (
        z[z.j >= 0]
        .sort_values(["date", "id"])
        .drop_duplicates(["t", "j"])
        .reset_index(drop=True)
    )
    stats["dates"] = len(z)
    z["day"] = m.days[z.t]
    z["buy"] = m.days[z.t + 1]
    z["weekend"] = z.day != z.date
    z["midnight"] = z.stamp.str[11:19] == "00:00:00"
    z["pathGap"] = (
        pd.to_datetime(
            z.path.str.extract(r"([0-9]{4}-[0-9]{2}-[0-9]{2})")[0], errors="coerce"
        )
        - z.date
    ).dt.days
    assert (
        (z.buy > z.day).all()
        and (z.day >= z.date).all()
        and (m.days[z.t - 1] < z.date).all()
        and z.t.max() + 32 <= m.last
    )
    return z, stats


def flags(kind, before, relative):
    r = kind == "reply"
    return {
        "R": r,
        "R0": r & (before == 0),
        "R1": r & (before == 1),
        "R2": r & (before >= 2),
        "RS": r & (relative > 0),
        "RW": r & (relative <= 0),
        "D1": (~r) & (before == 0),
        "D2": (~r) & (before == 1),
    }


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
    v, s = base.raw_tape(m)
    e, controls = lib.prior.extra(m, base.price(m, z, v, s), z, v, s)
    del v, s
    e = e.drop(
        columns=["other", "V", "priorV", "fullV", "prior_valid", *lib.prior.RULES]
    )
    for k, mask in flags(e.kind, e.before, e.relative).items():
        e[k] = mask
    assert e[["R0", "R1", "R2", "D1", "D2"]].sum(axis=1).eq(1).all()
    csv(e, "events")
    csv(controls, "peers")
    print(e[TESTS].sum(), flush=True)
    ref = lib.l182.matrix(m, "ref_close")
    op = lib.l182.matrix(m, "open")
    results = {k: base.evaluate(m, e[e[k]]) for k in TESTS}
    orders, curves = {}, {}
    for k, p in lib.holm({k: r["p"] for k, r in results.items()}).items():
        x = e[e[k]]
        r = results[k]
        r.update(
            holm=p, watch=bool(r["screen"] and p <= 0.05), audit=lib.describe(x, m)
        )
        orders[k], curves[k], r["account"] = lib.account(m, x, ref, op)
        for name, delay, slip in [("base", 0, 1), ("delay", 1, 1), ("double", 0, 2)]:
            a = lib.simulate(m, x, ref, op, delay, slip)
            if name == "base":
                assert (
                    abs(a["nav"] - r["account"]["nav"]) < 1e-6
                    and a["counts"] == r["account"]["counts"]
                )
            else:
                r[name] = a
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
