"""Post hoc audit. Relational reconstruction of disclosures and independent scalar checks."""

import sys

import numpy as np
import pandas as pd

from run234 import HERE, base, lib, write
from source234 import END, START, load

PRIOR_REPLAY = HERE.parent / "short-term-forced-2026-12-26"
sys.path.insert(0, str(PRIOR_REPLAY))
from replay233 import p2, trade

PERSON = ["code", "who"]


def join_windows(m):
    f, _ = load()
    f["i"] = m.days.get_indexer(f.trade)
    f["j"] = m.codes.get_indexer(f.code)
    f = f[(f.i >= 0) & (f.j >= 0)]
    known = f[f.date.notna()]
    x = (
        known[(known.date >= pd.Timestamp(START)) & (known.shares > 0)][
            [*PERSON, "date", "j"]
        ]
        .drop_duplicates()
        .reset_index(drop=True)
    )
    x["t"] = m.days.get_indexer(x.date, method="pad")
    x["idx"] = x.index
    a = x.merge(known.drop(columns="j"), on=PERSON, suffixes=("", "_file"))
    a = a[(a.date_file <= a.date) & (a.t - a.i).between(0, 19)].copy()
    a["cash"] = a.shares * a.cents
    a["latest"] = a.groupby("idx").i.transform("max") == a.i
    a["new"] = a.latest & (a.date_file < a.date)
    g = a.groupby("idx").agg(
        q=("shares", "min"),
        old=("new", "max"),
        n=("i", "nunique"),
        paid=("cash", "sum"),
        filing=("date_file", "min"),
        last=("trade", "max"),
    )
    u = x.join(g[(g.q > 0) & ~g.old], how="inner")
    u["repeat"] = u.n >= 2
    u["S"] = u.filing < u["last"]
    u = u.sort_values(
        ["t", "code", "repeat", "paid", "date", "who"],
        ascending=[True, True, False, False, True, True],
    ).drop_duplicates([*PERSON, "t"])
    future = u.merge(f[f.shares > 0][[*PERSON, "i"]], on=PERSON)
    u["again"] = u.idx.isin(future[(future.i - future.t).between(1, 10)].idx)
    return u


def audit(m, u):
    v, sign = base.raw_tape(m)
    u["valid"] = [
        np.isfinite(v[t - 10 : t + 1, j]).all() for t, j in zip(u.t, u.j, strict=True)
    ]
    u["p2"] = [
        p2(v[t - 10 : t + 1, j], sign[t - 9 : t + 1, j])
        for t, j in zip(u.t, u.j, strict=True)
    ]
    sel = u[u.repeat].drop_duplicates(["code", "t"]).copy()
    sel["buy"] = m.days[sel.t + 1].strftime("%Y-%m-%d")
    sel["eligible"] = (
        m.pool[sel.t, sel.j]
        & np.isfinite(v[sel.t, sel.j])
        & np.isfinite(v[sel.t - 1, sel.j])
        & (m.c[sel.t - 1, sel.j] > 0)
    )
    for path, screen in [("selection", sel), ("events", sel[sel.eligible])]:
        out = pd.read_csv(
            HERE / (path + ".csv.gz"), dtype={"code": str}, parse_dates=["date"]
        )
        assert len(screen) == len(out)
        for col in ["code", "buy", "date", "S", "t"]:
            assert (out[col].to_numpy() == screen[col].to_numpy()).all()
        np.testing.assert_allclose(out.amount, screen.paid / 100, rtol=0, atol=1e-7)
        np.testing.assert_array_equal(out.buy_days, screen.n)
    np.testing.assert_array_equal(out.V, screen.p2)
    errors = {}
    for delay, col in [(0, "net"), (1, "late_net")]:
        replay = [trade(m, r.t + 1 + delay, r.j)[0] for r in screen.itertuples()]
        errors[col] = abs(out[col] - replay).max()
        assert errors[col] < 1e-10
    a = u[m.days[u.t + 10] <= pd.Timestamp(END)].copy()
    a["day"] = m.days[a.t].strftime("%Y-%m-%d")
    check = (
        a.groupby(["day", "repeat", "valid", "p2"])
        .again.agg(["size", "sum"])
        .reset_index()
    )
    pd.testing.assert_frame_equal(
        check, pd.read_csv(HERE / "followup.csv"), check_dtype=False
    )
    return a, errors


def robust(a):
    data = {}
    for name, x in [("all", a), ("p2", a[a.p2]), ("other", a[a.valid & ~a.p2])]:
        out = {}
        for k, r in [("single", x[~x.repeat]), ("repeat", x[x.repeat])]:
            by = r.groupby(PERSON).again
            out[k] = {
                "pairs": by.ngroups,
                "equal_pair": by.mean().mean(),
                "first": by.first().mean(),
                "companies": r.code.nunique(),
                "equal_company": r.groupby("code").again.mean().mean(),
            }
        data[name] = out
    return data


def within(a):
    """Within the same issuer and name. Descriptive only, requires both regimes."""
    x = a[a.repeat & a.valid].copy()
    x["prior"] = x.n.clip(upper=5)
    x["year"] = x.day.str[:4]
    out = {}
    for label, fields in [
        ("person", PERSON),
        ("prior", ["prior"]),
        ("prior_year", ["prior", "year"]),
        ("firm", ["code"]),
    ]:
        by = x.groupby([*fields, "p2"]).again.agg(["mean", "size"]).unstack().dropna()
        weights = by["size"][True]
        m = by["mean"]
        out[label] = {
            "pairs": len(m),
            "p2_events": int(weights.sum()),
            "with": m[True].mean(),
            "without": m[False].mean(),
            "difference": (m[True] - m[False]).mean(),
            "p2_weighted_difference": np.average(m[True] - m[False], weights=weights),
        }
    return out


if __name__ == "__main__":
    assert lib.CUT <= pd.Timestamp("2023-11-01")
    m = lib.Market()
    all_rows = join_windows(m)
    follow, errors = audit(m, all_rows)
    write(
        "audit.json",
        {
            "observations": len(all_rows),
            "max_error": errors,
            "within": within(follow),
            "followup": robust(follow),
        },
    )
