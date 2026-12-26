"""Entry only after the dated document. Unpriceable publications remain in the inventory."""

import gzip
import json
import sys

import numpy as np
import pandas as pd

from source240 import END, HERE, START, source

PREV = HERE.parent / "short-term-stake-2026-12-25"
sys.path.insert(0, str(PREV))
import stake215 as lib

base = lib.base
REFS = lib.REFS
RULES = "TXBV"
ERRATA = {"1201762633", "1201765351"}
ROUNDING = "1203094840"


def safe(x):
    if isinstance(x, dict):
        return {str(k): safe(v) for k, v in x.items()}
    if isinstance(x, (list, tuple)):
        return [safe(v) for v in x]
    if isinstance(x, np.generic):
        x = x.item()
    if isinstance(x, float) and not np.isfinite(x):
        return None
    return x


def save(name, data):
    if name.endswith(".gz"):
        b = gzip.compress(data.to_csv(index=False).encode(), mtime=0)
    else:
        b = (
            json.dumps(safe(data), ensure_ascii=False, allow_nan=False, indent=2) + "\n"
        ).encode()
    (HERE / name).write_bytes(b)


def tags():
    rows, audit = source()
    lab = pd.read_csv(
        HERE / "manual.csv", dtype={"id": str}, parse_dates=["date"]
    ).rename(columns={"date": "actual"})
    f = pd.DataFrame(rows)
    assert set(lab.id) == set(f.id)
    a = f.merge(lab, on="id", validate="one_to_one")
    a["date"] = pd.to_datetime(a.date)
    a["T"] = a.group.eq("candidate")
    a["X"] = a.kind.eq("cross")
    a["B"] = a.X & a.method.isin(["bid", "market"])
    a["interval"] = a.note.str.contains("区间末")
    assert (a.actual.isna() | (a.actual <= a.date)).all()
    return a, audit


def align(m, a):
    assert (
        pd.Timestamp(START)
        <= a.date.min()
        <= a.date.max()
        <= pd.Timestamp(END)
        < lib.CUT
    )
    a = a.copy()
    a["t"] = m.days.searchsorted(a.date, side="right") - 1
    a["j"] = m.codes.get_indexer(a.code)
    a["day"] = m.days[a.t]
    a["buy"] = m.days[a.t + 1]
    a["weekend"] = a.date > a.day
    assert (
        (a.buy > a.date).all() and (a.day <= a.date).all() and a.t.max() + 32 <= m.last
    )
    return a.sort_values(["date", "id"]).reset_index(drop=True)


def choose(e, k):
    return e[e[k]].sort_values(["date", "id"]).drop_duplicates(["code", "buy"])


def scores(m, x, ref, op, k):
    s = choose(x, k)
    r = base.evaluate(m, s)
    y = s.dropna(subset=REFS)
    if r["dates"] < 11:
        r.update(p=1.0, screen=False)
    if r["dates"] < 2:
        r.update(
            gross=y.gross.mean(),
            net=y.net.mean(),
            late=y.late_net.mean(),
            win=(y.loc[y.status != 1, "net"] > 0).mean(),
        )
    g = (
        y.dropna(subset=["gap", "gap_style"])
        .groupby("day")[["gap", "gap_style"]]
        .mean()
    )
    keep = s[~s.id.isin(ERRATA | {ROUNDING})]
    r.update(
        gap=g.gap.mean(),
        gap_style=g.gap_style.mean(),
        gap_days=len(g),
        stress=y.groupby("day").stress.mean().mean(),
        strict_n=len(keep),
        strict_net=keep.groupby("day").net.mean().mean(),
        trim=y.groupby("day").net.mean().sort_values().iloc[:-3].mean(),
        pre10=y.groupby("day").ret10.mean().mean(),
    )
    fills, curves = [], []
    for lag, field in enumerate(("account", "late_account")):
        orders, nav, stats = lib.account(m, s, ref, op, delay=lag)
        cross = lib.simulate(m, s, ref, op, delay=lag)
        assert (
            abs(stats["nav"] - cross["nav"]) < 1e-6
            and stats["counts"] == cross["counts"]
        )
        r[field] = stats
        fills.append(orders.assign(rule=k, delay=lag))
        curves.append(nav.reset_index(names="day").assign(rule=k, delay=lag))
    return r, fills, curves


def main():
    assert lib.CUT <= pd.Timestamp("2023-11-01") and lib.H == 10
    raw, audit = tags()
    m = lib.Market()
    assert m.days[-1] < lib.CUT
    a = align(m, raw)
    z = a[a.j >= 0]
    e = lib.price(m, z)
    e["p2"] = e.V.copy()
    e["V"] = e.B & e.p2
    e["ret10"] = m.c[e.t, e.j] / m.c[e.t - 10, e.j] - 1
    a["eligible"] = a.id.isin(e.id)
    audit.update(
        eligible=len(e), absent=int((a.j < 0).sum()), last=str(m.days[m.last].date())
    )
    for k in RULES:
        a["pick_" + k] = a.id.isin(choose(e, k).id)
    save("selection.csv.gz", a)
    save("events.csv.gz", e)
    ref, op = lib.matrix(m)
    tests, orders, curves = {}, [], []
    for k in RULES:
        r, b, c = scores(m, e, ref, op, k)
        tests[k] = r
        orders.extend(b)
        curves.extend(c)
        print(k, r["n"], r["dates"], r["net"], r["p"], r["gap"], flush=True)
    for k, p in lib.holm({k: r["p"] for k, r in tests.items()}).items():
        r = tests[k]
        r.update(
            holm=p,
            watch=bool(
                r["screen"]
                and p <= 0.05
                and all(
                    r[h]["nav"] > 1e6 and r[h]["end_positions"] == 0
                    for h in ("account", "late_account")
                )
            ),
        )
    save("orders.csv.gz", pd.concat(orders, ignore_index=True))
    save("curves.csv.gz", pd.concat(curves, ignore_index=True))
    save("results.json", {"audit": audit, "tests": tests})


if __name__ == "__main__":
    main()
