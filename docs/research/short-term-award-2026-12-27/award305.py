"""Reproduce L-295 trade, control and account conventions for L-305 contract awards."""

import json
import sys
from hashlib import sha256

import pandas as pd

from titles305 import HERE, source

PREV = HERE.parent / "short-term-preview-2026-12-27"
sys.path.insert(0, str(PREV))
# isort: split
import preview295 as lib

base = lib.base
TESTS = ["P", "PN", "PR", "N", "NP", "N0", "G", "GH", "GL", "GC"]


def digest():
    paths = [
        HERE / k
        for k in (
            "PLAN.md",
            "pages.json.gz",
            "grid.json",
            "pdf305.py",
            "strict305.py",
            "CHECK.md",
            "award305.py",
            "titles305.py",
            "fetch305.py",
        )
    ] + [
        HERE.parent / "short-term-annual-letter-2026-12-27/fetch299.py",
        PREV / "preview295.py",
        PREV / "fetch295.py",
        PREV / "pdf295.py",
        lib.PRIOR / "study218.py",
        HERE.parent / "short-term-stake-block-2026-12-25/study216.py",
        base.HERE / "l185.py",
        base.EARLIER / "scan.py",
        base.OLD / "engine.py",
    ]
    return sha256(b"".join(x.read_bytes() for x in paths)).hexdigest()


def chronological(records, days):
    z = pd.DataFrame(records)
    z["date"] = pd.to_datetime(z.date)
    z["t"] = days.searchsorted(z.date)
    z["rankStage"] = z.kind.map({"notice": 0, "candidate": 1, "other": 2})
    z = z.sort_values(
        ["code", "t", "rankStage", "grid", "date", "id"],
        ascending=[True, True, True, False, True, True],
    )
    # Retain all earlier disclosures, including the ones not selected as representatives.
    prior = {}
    for code, x in z.groupby("code", sort=False):
        last = previous = None
        for day, g in x.groupby("t", sort=False):
            r = g.iloc[0]
            before = (r.date - last).days if last is not None else -1
            gap = (r.date - previous[0]).days if previous else -1
            prior[r.id] = (before, gap, previous[1] if previous and gap <= 60 else "")
            last = g.date.max()
            c = g[g.kind.eq("candidate")].sort_values(
                ["date", "id"], ascending=[False, True]
            )
            if len(c):
                previous = c.iloc[0].date, c.iloc[0].id
    z = z[z.id.isin(prior)].copy()
    z["priorDays"], z["candidateDays"], z["priorId"] = zip(
        *(prior[i] for i in z.id), strict=True
    )
    z["day"] = days[z.t]
    z = z[z.day >= "2011-01-01"].copy()
    z["gridCount"] = z.groupby("t").grid.transform("sum")
    return z.sort_values(["t", "code"]).reset_index(drop=True)


def arrange(m):
    records, stats = source()
    z = chronological(records, m.days)
    stats["representatives"] = len(z)
    z["j"] = m.codes.get_indexer(z.code)
    stats["absent"] = int((z.j < 0).sum())
    z = z[z.j >= 0].copy()
    z["buy"] = m.days[z.t + 1]
    z["midnight"] = z.stamp.str[11:19] == "00:00:00"
    z["weekend"] = z.date != z.day
    z["pathGap"] = (
        pd.to_datetime(z.path.str.extract(r"(\d{4}-\d{2}-\d{2})")[0], errors="coerce")
        - pd.to_datetime(z.stamp.str[:10])
    ).dt.days
    assert (
        (z.day >= z.date).all()
        and (m.days[z.t - 1] < z.date).all()
        and z.t.max() + 32 <= m.last
    )
    return z, stats


def flags(x):
    p = x.kind.eq("candidate")
    n = x.kind.eq("notice")
    repeat = x.priorDays.between(1, 365)
    seen = x.candidateDays.between(1, 60)
    return {
        "P": p,
        "PN": p & ~repeat,
        "PR": p & repeat,
        "N": n,
        "NP": n & seen,
        "N0": n & ~seen,
        "G": x.grid,
        "GH": x.grid & x.ratio.ge(10),
        "GL": x.grid & x.ratio.lt(10),
        "GC": x.grid & x.gridCount.ge(3),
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
    v, s = base.raw_tape(m)
    z, stats = arrange(m)
    print(stats, flush=True)
    e, controls = lib.prior.extra(m, base.price(m, z, v, s), z, v, s)
    del v, s
    e = e.drop(
        columns=["other", "V", "priorV", "fullV", "prior_valid", *lib.prior.RULES]
    )
    proofs = json.loads((HERE / "grid.json").read_text())
    values = {r["id"]: r["ratio"] for r in proofs}
    assert set(e[e.grid].id) <= values.keys()
    e["ratio"] = e.id.map(values)
    for k, mask in flags(e).items():
        e[k] = mask
    assert (e.P == (e.PN | e.PR)).all() and (e.N == (e.NP | e.N0)).all()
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
