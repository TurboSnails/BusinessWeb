"""Reproduce L-295 trade, control and account conventions for L-303 trading resumptions."""

import json
import sys
from hashlib import sha256

import numpy as np
import pandas as pd

from titles303 import HERE, source

PREV = HERE.parent / "short-term-preview-2026-12-27"
sys.path.insert(0, str(PREV))
# isort: split
import preview295 as lib

base = lib.base
TESTS = ["ALL", "STOP", "UP", "DOWN", "LAG", "LEAD", "CATCH", "DRAG"]


def digest():
    paths = [
        HERE / k
        for k in (
            "PLAN.md",
            "pages.json.gz",
            "resume303.py",
            "titles303.py",
            "fetch303.py",
        )
    ] + [
        HERE.parent / "short-term-annual-letter-2026-12-27/fetch299.py",
        PREV / "preview295.py",
        PREV / "fetch295.py",
        lib.PRIOR / "study218.py",
        HERE.parent / "short-term-stake-block-2026-12-25/study216.py",
        base.HERE / "l185.py",
        base.EARLIER / "scan.py",
        base.OLD / "engine.py",
    ]
    return sha256(b"".join(x.read_bytes() for x in paths)).hexdigest()


def locate(live, start):
    r = next((k for k in range(start, start + 3) if live[k]), None)
    if r is None or not live[r + 1]:
        return None
    p = next((k for k in range(r - 1, r - 12, -1) if live[k]), None)
    if p is None or p == r - 1:
        return None
    return p, r


def arrange(m, v):
    records, stats = source()
    z = pd.DataFrame(records)
    stamp = pd.to_datetime(z.stamp.str[:10])
    path = pd.to_datetime(
        z.path.str.extract(r"([0-9]{4}-[0-9]{2}-[0-9]{2})")[0], errors="coerce"
    )
    z["date"] = pd.concat([stamp, path], axis=1).max(axis=1)
    z["pathGap"] = (path - stamp).dt.days
    z["midnight"] = z.stamp.str[11:19] == "00:00:00"
    z["start"] = m.days.searchsorted(z.date)
    z["j"] = m.codes.get_indexer(z.code)
    stats["absent"] = int((z.j < 0).sum())
    z = z[(z.date <= "2023-07-31") & (z.j >= 0)].copy()
    z["weekend"] = z.date != m.days[z.start]
    active = np.isfinite(v)
    z["pair"] = [locate(active[:, j], i) for i, j in zip(z.start, z.j, strict=True)]
    z = z.dropna(subset=["pair"]).copy()
    stats["paired"] = len(z)
    z["p"], z["r"] = zip(*z.pop("pair"), strict=True)
    z = (
        z.sort_values(["date", "id"], ascending=[False, True])
        .drop_duplicates(["j", "r"])
        .reset_index(drop=True)
    )
    stats["dates"] = len(z)
    z["t"] = z.r + 1
    z["pre"] = m.days[z.p]
    z["resume"] = m.days[z.r]
    z["day"] = m.days[z.t]
    z["buy"] = m.days[z.t + 1]
    z["halt"] = z.r - z.p - 1
    z["blocked"] = ~(m.buy[z.r, z.j] & m.buy[z.t, z.j])
    z["move"] = m.c[z.t, z.j] / m.c[z.p, z.j] - 1
    assert (
        (z.resume >= z.date).all()
        and (z.day > z.resume).all()
        and z.t.max() + 32 <= m.last
    )
    return z, stats


def industry(m, p, r, j):
    ok = m.pool[p] & (m.ind[p] == m.ind[p, j])
    ok[j] = False
    n = int(ok.sum())
    return n, np.median(m.close_ff[r - 1, ok] / m.c[p, ok] - 1) if n >= 5 else np.nan


def flags(kind, relative, sector, move):
    lag = (sector > 0) & (move < sector)
    return {
        "ALL": kind.notna(),
        "STOP": kind == "stop",
        "UP": relative > 0,
        "DOWN": relative <= 0,
        "LAG": lag,
        "LEAD": (sector > 0) & (move >= sector),
        "CATCH": lag & (relative > 0),
        "DRAG": lag & (relative <= 0),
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
    z, stats = arrange(m, v)
    print(stats, flush=True)
    e, controls = lib.prior.extra(m, base.price(m, z, v, s), z, v, s)
    del v, s
    e = e.drop(
        columns=["other", "V", "priorV", "fullV", "prior_valid", *lib.prior.RULES]
    )
    e["sectorN"], e["sector"] = zip(
        *(industry(m, q.p, q.r, q.j) for q in e.itertuples()), strict=True
    )
    assert e.move.notna().all()
    for k, mask in flags(e.kind, e.relative, e.sector, e.move).items():
        e[k] = mask
    assert (e.LAG == (e.CATCH | e.DRAG)).all()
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
