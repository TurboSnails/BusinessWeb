"""Build two panels. Reports are available at different times for diagnosis and trading."""

import gzip
import json
import sys
from pathlib import Path

import numpy as np
import pandas as pd

HERE = Path(__file__).resolve().parent
PREV = HERE.parent / "short-term-stake-2026-12-25"
sys.path.insert(0, str(PREV))
import stake215 as lib

base = lib.base
END = pd.Timestamp("2023-08-11")
RULES = "CFWLPQ"


def safe(x):
    if isinstance(x, dict):
        return {str(k): safe(v) for k, v in x.items()}
    if isinstance(x, (list, tuple)):
        return [safe(v) for v in x]
    if isinstance(x, np.generic):
        return safe(x.item())
    return None if isinstance(x, float) and not np.isfinite(x) else x


def save(name, x):
    if name.endswith(".gz"):
        content = gzip.compress(x.to_csv(index=False).encode(), mtime=0)
    else:
        content = (json.dumps(safe(x), allow_nan=False, indent=2) + "\n").encode()
    (HERE / name).write_bytes(content)


def read(name):
    return pd.read_csv(
        HERE / (name + ".csv.gz"), dtype={"code": str}, float_precision="round_trip"
    )


def clean(m):
    a = pd.read_csv(
        HERE / "counts.csv.gz",
        dtype={"security_code": str},
        parse_dates=["end_date", "hold_notice_date", "pre_end_date"],
    ).rename(
        columns={
            "security_code": "code",
            "end_date": "end",
            "hold_notice_date": "ann",
            "holder_num": "n",
            "total_a_shares": "shares",
        }
    )
    assert max(a.end.max(), a.ann.max()) <= END < lib.CUT
    a["j"] = m.codes.get_indexer(a.code)
    a["s"] = m.days.searchsorted(a.end, side="right") - 1
    a["t"] = a.s + 5
    a["day"] = m.days[a.t]
    bad = (a.n <= 0) | (a.shares <= 0) | a.n.isna() | a.shares.isna()
    sec = pd.read_parquet(
        lib.store.market_dir("cn") / "securities.parquet", columns=["code", "exchange"]
    )
    mainland = a.code.isin(sec.loc[sec.exchange.isin(["SSE", "SZSE"]), "code"])
    z = a[mainland & (a.j >= 0) & ~bad & (a.end <= a.ann)].copy()
    z = z.sort_values(["code", "end", "ann"])
    k = ["code", "end"]
    z = z[z.ann == z.groupby(k).ann.transform("min")].drop_duplicates(
        k + ["n", "shares"]
    )
    z = z[~z.duplicated(k, keep=False)]
    source = z.set_index(k).n
    hh = source.reindex(pd.MultiIndex.from_arrays([z.code, z.pre_end_date])).to_numpy()
    audit = {
        "raw": len(a),
        "codes": a.code.nunique(),
        "bad_count_shares": bad.sum(),
        "external": (a.j < 0).sum(),
        "other_market": (~mainland).sum(),
        "early": (a.end > a.ann).sum(),
        "valid": len(z),
        "comparable": np.isfinite(hh).sum(),
        "disagree": (np.isfinite(hh) & (hh != z.pre_holder_num)).sum(),
    }
    return z.drop(columns=["pre_end_date", "pre_holder_num"]), audit


def pair(m, z, trade):
    # A baseline may be delayed past its own fifth day, but known by the current decision.
    a = z[m.days[z.s] >= pd.Timestamp("2015-01-01")].copy()
    if trade:
        a = a[(a.ann <= a.day) & (a.day <= END)]
    a = a.sort_values("end").drop_duplicates(["code", "s"], keep="last")
    if trade:
        a = a[~a.end.dt.is_quarter_end]
    b = z[["code", "s", "ann", "end", "n", "shares"]].rename(
        columns={
            "s": "b",
            "ann": "b_ann",
            "end": "b_end",
            "n": "b_n",
            "shares": "b_shares",
        }
    )
    pairs = [a.merge(b.assign(s=b.b + h), on=["code", "s"]) for h in range(10, 17)]
    x = pd.concat(
        [frame for frame in pairs if len(frame)] or pairs[:1], ignore_index=True
    )
    if trade:
        x = x[x.b_ann <= x.day]
    x = x.sort_values(["s", "j", "b", "b_end"]).drop_duplicates(
        ["code", "s"], keep="last"
    )
    audit = {
        "ends": len(a),
        "paired": len(x),
        "unchanged": (x.shares == x.b_shares).sum(),
    }
    x = x[x.shares == x.b_shares].copy()
    x["span"] = x.s - x.b
    x["growth"] = x.n / x.b_n - 1
    x["decline"] = x.n < x.b_n
    x["period"] = m.days[x.s]
    x["start"] = m.days[x.b]
    assert x.span.between(10, 16).all() and not x.duplicated(["code", "s"]).any()
    if trade:
        assert (
            (x.b_ann <= x.day)
            & (x.ann <= x.day)
            & (x.day <= END)
            & ~x.end.dt.is_quarter_end
        ).all()
    return x.reset_index(drop=True), audit


def pattern(m, v, sgn, i, j):
    ij = (i[None, :] + np.arange(-10, 1)[:, None], j)
    a, b = v[ij], sgn[ij]
    # Integer share counts avoid borderline rounding discrepancies.
    assert np.nanmax(np.abs(a - np.rint(a))) < 1e-5
    f, g = base.patterns(np.rint(a), b, m.c[i[None, :] + np.arange(-59, 1)[:, None], j])
    return (
        f[2],
        g[2],
        (b[1:] > 0).sum(0),
        m.c[i, j] / m.c[i - 10, j] - 1,
        m.group[i, j] // 5,
    )


def tape(m, x, v, sgn, audit, trade):
    b, s, t, j = [x[k].to_numpy() for k in ("b", "s", "t", "j")]
    ok = m.pool[b, j] & m.pool[s, j]
    for h in range(17):
        ok &= np.isfinite(v[np.minimum(b + h, s), j])
    audit["interval_pool"] = ok.sum()
    if trade:
        ok &= (
            m.pool[t, j]
            & np.isfinite(v[t, j])
            & np.isfinite(v[t - 1, j])
            & (m.c[t - 1, j] > 0)
        )
    a = x[ok].copy().reset_index(drop=True)
    audit["ready"] = len(a)
    a["ret"] = m.c[s[ok], j[ok]] / m.c[b[ok], j[ok]] - 1
    for name, i in [("s", s), ("b", b)]:
        with np.errstate(divide="ignore", invalid="ignore"):
            fields = pattern(m, v, sgn, i[ok], j[ok])
        for k, y in zip(["p2", "mixed", "up", "r10", "size"], fields, strict=True):
            a[name + "_" + k] = y
    assert np.isfinite(a.ret).all()
    return a


def cohort(g):
    a = g.sort_values("code").copy().reset_index(drop=True)
    assert len(a) >= 20 and a.code.is_unique
    r = a.ret.to_numpy()
    d = np.abs(r[:, None] - r[None, :])
    np.fill_diagonal(d, np.inf)
    ids = np.argsort(d, axis=1, kind="stable")[:, :10]
    value = np.log1p(a.growth.to_numpy())
    a["expected"] = np.median(value[ids], axis=1)
    a["surprise"] = value - a.expected
    a["rank"] = (a.surprise.rank(method="average") - 0.5) / len(a)
    a["mean_span_diff"] = np.abs(
        a.span.to_numpy()[ids] - a.span.to_numpy()[:, None]
    ).mean(1)
    a["mean_ret_diff"] = np.take_along_axis(d, ids, axis=1).mean(1)
    a["sel_C"] = c = a["rank"] <= 0.25
    a["sel_F"] = f = a["rank"] >= 0.75
    a["sel_W"] = c & (a.ret > a.ret.median())
    a["sel_L"] = c & (a.ret <= a.ret.median())
    a["sel_P"] = c & a.s_p2
    a["sel_Q"] = f & a.s_p2
    a["batch"] = len(a)
    return a


def build(m, v, sgn):
    z, audit = clean(m)
    for trade, tag in [(False, "diagnosis"), (True, "trading")]:
        x, a = pair(m, z, trade)
        x = tape(m, x, v, sgn, a, trade)
        audit[tag] = a
        if not trade:
            save("intervals.csv.gz", x)
        else:
            a["days"] = x.s.nunique()
            x = pd.concat(
                [cohort(g) for _, g in x.groupby("s") if len(g) >= 20],
                ignore_index=True,
            )
            a.update(
                cohorts=x.s.nunique(),
                rows=len(x),
                codes=x.code.nunique(),
                mean_span_diff=x.mean_span_diff.mean(),
                mean_ret_diff=x.mean_ret_diff.mean(),
                median_lag=(x.ann - x.end).dt.days.median(),
            )
            x["buy"] = m.days[x.t + 1]
            x["weekend"] = False
            assert (x.buy > x.day).all() and x.t.max() + lib.H + 22 <= m.last
            save("batches.csv.gz", x)
            return x, audit
