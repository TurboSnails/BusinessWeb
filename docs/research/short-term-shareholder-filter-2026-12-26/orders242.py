"""Freeze pre-veto orders, with no outcome fields. Disclosures are as of decision time."""

import sys
from pathlib import Path

import numpy as np
import pandas as pd

HERE = Path(__file__).resolve().parent
UNLOCK = HERE.parent / "short-term-unlock-2026-12-25"
GAP = HERE.parent / "short-term-gap-calendar-2026-12-25"
COUNT = HERE.parent / "short-term-shareholders-2026-12-26"
sys.path[:0] = [str(UNLOCK), str(GAP)]
import calendar192 as cal
import l171 as lib

RULES = "GEU"


def quarters():
    a = pd.read_csv(
        COUNT / "counts.csv.gz",
        dtype={"security_code": str},
        parse_dates=["end_date", "hold_notice_date"],
    ).rename(
        columns={
            "security_code": "code",
            "end_date": "period",
            "hold_notice_date": "ann",
            "holder_num": "n",
            "total_a_shares": "shares",
        }
    )
    assert a.ann.max() <= pd.Timestamp("2023-08-11") < lib.CUT
    z = a[
        a.period.dt.is_quarter_end & (a.n > 0) & (a.shares > 0) & (a.period <= a.ann)
    ][["code", "period", "ann", "n", "shares"]]
    key = ["code", "period"]
    z = z[z.ann == z.groupby(key).ann.transform("min")].drop_duplicates()
    z = z[~z.duplicated(key, keep=False)].copy()
    z["q"] = z.period.dt.year * 4 + z.period.dt.quarter
    z["n"] = z.n.astype(np.int64)
    return z.sort_values(["code", "period"])


def tag(r, d):
    rows = d.get(r.code)
    if not rows:
        return {"reason": "absent", "skip": False}
    known = [a for a in rows if a.ann <= r.day]
    if not known:
        return {"reason": "not_yet", "skip": False}
    last = max(known, key=lambda a: a.q)
    age = (r.day - last.period).days
    out = {
        "period": last.period,
        "ann": last.ann,
        "n": last.n,
        "shares": last.shares,
        "age": age,
        "skip": False,
    }
    if age > 180:
        return out | {"reason": "stale"}
    prior = next((a for a in known if a.q == last.q - 1), None)
    if prior is None:
        return out | {"reason": "no_previous"}
    out.update(
        prev_period=prior.period,
        prev_ann=prior.ann,
        prev_n=prior.n,
        prev_shares=prior.shares,
    )
    if last.shares != prior.shares:
        return out | {"reason": "capital"}
    return out | {
        "reason": "ok",
        "growth": last.n / prior.n - 1,
        "skip": 5 * last.n >= 6 * prior.n,
    }


def candidates(m):
    g = pd.read_csv(
        GAP / "roster.csv",
        usecols=["code", "day", "t", "j", "eligible"],
        dtype={"code": str},
        parse_dates=["day"],
    )
    e = pd.read_csv(
        cal.GAP / "events.csv",
        usecols=["code", "day", "t", "j", "dated"],
        dtype={"code": str},
        parse_dates=["day"],
    )
    u = lib.lift_data()
    u = (
        u[(u.free_shares > 0) & (u.free_type == lib.TYPES[1])]
        .rename(columns={"free_date": "day"})
        .copy()
    )
    u["t"] = m.days.get_indexer(u.day)
    u["j"] = m.codes.get_indexer(u.code)
    keys = ["code", "day", "t", "j"]
    books = [
        g[g.eligible][keys],
        e[e.dated][keys],
        u[(u.t >= 0) & (u.j >= 0) & m.pool[u.t, u.j]][keys],
    ]
    assert [len(x) for x in books[:2]] == [2116, 982]
    allrows = pd.concat(
        [x.assign(book=k) for k, x in zip(RULES, books, strict=True)], ignore_index=True
    )
    assert (m.days[allrows.t] == allrows.day).all() and (
        m.codes[allrows.j] == allrows.code
    ).all()
    assert not allrows.duplicated(["book", "day", "code"]).any()
    allrows["adv"] = m.adv[allrows.t, allrows.j]
    allrows["split"] = m.explore[allrows.j]
    allrows = allrows.sort_values(
        ["book", "day", "adv", "j"], ascending=[True, True, False, True]
    )
    allrows["slot"] = 1 + allrows.groupby(["book", "day"]).cumcount()
    return allrows.reset_index(drop=True)


def build():
    assert lib.CUT <= pd.Timestamp("2023-11-01")
    m = lib.Market()
    assert m.days[-1] < lib.CUT
    a = candidates(m)
    z = a[a.slot <= 5].reset_index(drop=True)
    d = {code: list(g.itertuples()) for code, g in quarters().groupby("code")}
    flags = pd.DataFrame([tag(r, d) for r in z.itertuples()])
    x = pd.concat([z, flags], axis=1)
    x["buy"] = m.days[x.t + 1]
    assert (x.buy > x.day).all()
    a.to_csv(HERE / "roster.csv", index=False)
    x.to_csv(HERE / "slots.csv", index=False)
    print(
        a.groupby("book").size(),
        x.groupby("book").skip.agg(["sum", "size"]),
        x.groupby(["book", "reason"]).size(),
    )
    print(x[x.skip].groupby("book").day.nunique())
    return x


def load():
    return pd.read_csv(
        HERE / "slots.csv",
        dtype={"code": str},
        parse_dates=["day", "buy", "ann", "period", "prev_ann", "prev_period"],
        float_precision="round_trip",
    )


if __name__ == "__main__":
    build()
