"""Exit on a disclosed earnings downgrade. Use frozen January inventory and execution."""

import gzip
import json
import sys
from hashlib import sha256
from pathlib import Path

import numpy as np
import pandas as pd

HERE = Path(__file__).resolve().parent
CORE = HERE.parent / "short-term-merger-exit-2026-12-28"
EVENTS = HERE.parent / "short-term-revision-2026-12-28"
sys.path[:0] = [str(CORE), str(EVENTS)]
import study346 as engine
import study348 as source

lib, base, TESTS = engine.lib, engine.base, engine.TESTS


def digest():
    h = sha256((engine.digest() + source.digest()).encode())
    for p in [
        HERE / "PLAN.md",
        HERE / "study350.py",
        EVENTS / "events.csv.gz",
        EVENTS / "selection.csv.gz",
        CORE / "initial.csv.gz",
    ]:
        h.update(p.read_bytes())
    return h.hexdigest()


def csv(d, name):
    (HERE / (name + ".csv.gz")).write_bytes(
        gzip.compress(d.to_csv(index=False).encode(), mtime=0)
    )


def inputs(m):
    data = pd.read_csv(
        EVENTS / "events.csv.gz",
        dtype={"id": str, "code": str},
        parse_dates=["date", "day"],
        usecols=[
            "id",
            "code",
            "date",
            "day",
            "t",
            "j",
            "D",
            "path",
            "oldLow",
            "oldHigh",
            "newLow",
            "newHigh",
        ],
    )
    z = data[data.D].copy()
    assert len(z) == 431 and (z.oldLow > z.newHigh).all()
    assert (m.codes[z.j] == z.code).all() and (m.days[z.t] == z.day).all()
    assert m.pool[z.t, z.j].all()
    z["year"] = z.day.dt.year
    exclude = pd.read_csv(
        EVENTS / "selection.csv.gz", dtype={"code": str}, usecols=["j", "t", "code"]
    )
    assert (m.codes[exclude.j] == exclude.code).all()
    return z, exclude.groupby("t").j.agg(set).to_dict()


def eligible(z, inv):
    merged = z.merge(
        inv, on=["year", "j", "code"], how="left", validate="many_to_one"
    ).sort_values(["t", "code"])
    merged["reason"] = np.select(
        [
            ~merged.year.isin(engine.YEARS),
            merged.i.isna(),
            merged.q.eq(0),
            merged.date <= merged.entry,
        ],
        ["prior", "outside", "unfilled", "early"],
        "use",
    )
    kept = merged.loc[merged.reason == "use"]
    merged.loc[kept[kept.duplicated(["year", "code"])].index, "reason"] = "repeat"
    return merged


def select(m, inv):
    z, exclusions = inputs(m)
    active = eligible(z, inv)
    csv(active, "eligibility")
    held = inv.loc[inv.q.gt(0)].set_index(["year", "j"])
    rows = []
    for r in active[active.reason.eq("use")].itertuples():
        y, t, j = r.year, r.t, r.j
        available = held.loc[y].index.to_numpy()
        a = available[
            m.pool[t, available]
            & (m.ind[t, available] == m.ind[t, j])
            & ~np.isin(available, list(exclusions[t]))
        ]
        dist = np.abs(m.c[t, a] / m.c[t - 20, a] - m.c[t, j] / m.c[t - 20, j])
        assert np.isfinite(dist).all() and j not in a
        peers = a[np.lexsort((m.codes[a].to_numpy(), dist))[:3]] if len(a) >= 3 else []
        for rank, k in enumerate([j, *peers]):
            item = held.loc[(y, k)]
            rows.append(
                {
                    "id": r.id,
                    "year": y,
                    "t": t,
                    "day": r.day,
                    "rank": rank,
                    "j": k,
                    "code": item.code,
                    "units": item.units,
                    "q": item.q,
                    "i": item.i,
                    "split": m.explore[k],
                    "baseValue": item.units * m.c[t, k],
                    "reaction": m.c[t, k] / m.c[t - 1, k] - 1,
                    "gap": m.o[t + 1, k] / m.c[t, k] - 1,
                }
            )
    return pd.DataFrame(rows), active.reason.value_counts().to_dict()


def detail(m, op, f, r, delay, factor):
    x = engine.trade(m, op, f, r, delay, factor)
    j = r.j
    s, b = x["s"], x["rebuy"]
    gross = x["sold"] * op[s, j] if x["sold"] else 0.0
    due = (
        (gross * (m.close_ff[b, j] if x["unrestored"] else m.o[b, j]) / m.o[s, j])
        if gross
        else 0.0
    )
    friction = gross - due - x["increment"]
    assert friction >= -1e-5
    return x | {
        "grossSale": gross,
        "due": due,
        "stockFees": friction,
        "preSale": m.o[s, j] / m.c[r.t, j] - 1,
    }


def main():
    assert lib.CUT <= pd.Timestamp("2023-11-01")
    m = lib.Market()
    assert m.days[-1] < lib.CUT
    op = lib.l182.matrix(m, "open")
    inv = engine.inventory(m, op, lib.l182.matrix(m, "ref_close"))
    assert inv.to_csv(index=False).encode() == gzip.decompress(
        (CORE / "initial.csv.gz").read_bytes()
    )
    signals, counts = select(m, inv)
    print(counts, flush=True)
    f = engine.etf(m.days)
    tables = {}
    for mode, (delay, factor) in engine.MODES.items():
        rows = [detail(m, op, f, r, delay, factor) for r in signals.itertuples()]
        z = pd.concat([signals, pd.DataFrame(rows)], axis=1)
        for key in ["s", "b", "rebuy", "fundEnd"]:
            z[key + "Date"] = pd.Series(m.days[z[key].clip(lower=0)]).where(z[key] >= 0)
        tables[mode] = z
    orders = pd.concat(tables, names=["mode", "row"]).reset_index()
    csv(orders, "orders")
    tests = {k: engine.evaluate(m, orders, f, k) for k in TESTS}
    for k, p in lib.holm({k: v["p"] for k, v in tests.items()}).items():
        v = tests[k]
        byYear = v["cases"]
        for case in byYear.values():
            assert sum(a["n"] for a in case["annual"].values()) == case["all"]["n"]
            # January portfolios are independent. Cash cannot move across years.
            annual = case["annual"]
            for name, years in {
                "all": engine.YEARS,
                "before": range(2013, 2021),
                "after": range(2021, 2024),
                "no2015": [y for y in engine.YEARS if y != 2015],
            }.items():
                case[name]["available"] = min(annual[y]["available"] for y in years)
        funded = all(
            a["available"] >= 0
            for case in byYear.values()
            for a in case["annual"].values()
        )
        v.update(holm=p, watch=bool(v["screen"] and funded and p <= 0.05))
        print(
            k,
            v["matched"],
            v["dates"],
            v["cases"]["normal"]["all"],
            v["holm"],
            v["watch"],
        )
    out = {
        "hash": digest(),
        "inventory": int(inv.q.gt(0).sum()),
        "eligibility": counts,
        "tests": tests,
    }
    (HERE / "results.json").write_text(
        json.dumps(out, indent=2, default=float, allow_nan=False) + "\n"
    )


if __name__ == "__main__":
    main()
