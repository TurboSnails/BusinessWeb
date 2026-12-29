"""Build the entire opportunity set first. Only then link subsequent distributions."""

import sys
from pathlib import Path

import numpy as np
import pandas as pd

HERE = Path(__file__).resolve().parent
CLOCK = HERE.parent / "short-term-dividend-clock-2026-12-29"
sys.path.insert(0, str(CLOCK))
import study385 as prev

YEARS = range(2017, 2023)
CYCLES = ["20", "M"]


def timing(days, b):
    boundary = days[b] + pd.DateOffset(months=1)
    for k, t in [("20", b + 20), ("M", int(days.searchsorted(boundary)))]:
        yield k, t, days[t] <= boundary < days[t + 1]


def schedule(days):
    for y in YEARS:
        for month in range(1, 13):
            first = days.searchsorted(pd.Timestamp(y, month, 1))
            nxt = days.searchsorted(pd.Timestamp(y, month, 1) + pd.DateOffset(months=2))
            for rank in range(10):
                b = first + rank
                assert (
                    days[b].month == month
                    and days[nxt + rank].month == (month + 1) % 12 + 1
                )
                yield y, ((month - 1) % 2) * 10 + rank + 1, b, nxt + rank


def positions(m, z, cl, op):
    out = []
    high = z[z.high].sort_values("ex")
    for y, phase, b, nxt in schedule(m.days):
        day = m.days[b]
        limit = np.floor(cl[b - 1] * 105 + 1e-7) / 100
        pool = (
            m.pool[b - 1]
            & (limit > 0)
            & (limit * 1010 <= 20000)
            & m.codes.str.startswith(("00", "30", "60", "68"))
        )
        j = np.flatnonzero(pool)
        start = m.days.searchsorted(day - pd.Timedelta(days=365))
        recent = high[(high.t < b) & (high.t >= start)]
        has = np.isin(j, recent.j)
        ok = m.buy[b, j] & (op[b, j] <= limit[j] + 1e-8)
        tab = pd.DataFrame(
            {
                "code": m.codes[j],
                "year": y,
                "phase": phase,
                "b": b,
                "j": j,
                "buy": day.strftime("%Y-%m-%d"),
                "D": has,
                "limit": limit[j],
                "filled": ok,
            }
        )
        cost = op[b, j] * 1000
        assert ((cost * (1 + m.slip[b, j] + m.rb[b]) + 5)[ok] <= 20000).all()
        for k, t, edge in timing(m.days, b):
            tab["sell" + k] = m.days[t].strftime("%Y-%m-%d")
            tab["edge" + k] = edge
            tab["overlap" + k] = t + 10 >= nxt
            tab["lateBase" + k] = ok & (m.next_sell[t, j] >= nxt)
        out.append(tab)
    a = pd.concat(out, ignore_index=True)
    assert a.buy.nunique() == 720 and not a.duplicated(["buy", "code"]).any()
    return a


def signals(m, z, events, cl, ref, op, pool):
    valid = np.isfinite(cl) & (cl > 0)
    plain = np.abs(ref - np.roll(cl, 1, axis=0)) <= 0.01000001
    byday = {b: g for b, g in pool[pool.filled].groupby("b")}
    rows = []
    for e in z[z.high].itertuples():
        x, j = e.t, e.j
        for b in range(x - 25, x):
            if b not in byday:
                continue
            for k, t, edge in timing(m.days, b):
                if not edge or t <= x:
                    continue
                if not valid[b:t, j].all() or events[b + 1 : t, j].sum() != 1:
                    continue
                if not plain[b + 1 : x, j].all() or not plain[x + 1 : t, j].all():
                    continue
                rows.append(
                    (
                        e.code,
                        j,
                        b,
                        x,
                        t,
                        True,
                        e.cash10 / 10,
                        cl[x - 1, j],
                        cl[t - 1, j],
                        k,
                    )
                )
    a = pd.DataFrame(
        rows,
        columns=[
            "code",
            "j",
            "b",
            "x",
            "t",
            "high",
            "cash",
            "recordClose",
            "close",
            "cycle",
        ],
    )
    a = a.merge(
        pool.loc[pool.filled, ["b", "j", "D", "phase", "year"]],
        on=["b", "j"],
        validate="many_to_one",
    )
    assert not a.duplicated(["b", "code", "cycle"]).any()
    a = prev.fill(m, a, op, cl, ref, events)
    for k in ("net", "tax", "stress"):
        a[k + "Yuan"] = a[k] * a.close / 10
    return a.sort_values(["buy", "cycle", "code"])


def save(a, name):
    a.to_csv(HERE / name, index=False, compression={"method": "gzip", "mtime": 0})


def run():
    m = prev.Market()
    op, cl, ref = prev.read_raw(m)
    z, excluded, _ = prev.candidates(m, cl, ref)
    ev = np.zeros(cl.shape, bool)
    for d, j in excluded.items():
        if d >= 0:
            ev[d, j] = True
    a = positions(m, z, cl, op)
    print(len(a), a.filled.sum(), a.D.sum(), flush=True)
    hits = signals(m, z, ev, cl, ref, op, a)
    print(hits.groupby(["cycle", "D"]).size())
    save(a.drop(columns=["j", "b"]), "pool.csv.gz")
    save(hits, "signals.csv.gz")


if __name__ == "__main__":
    run()
