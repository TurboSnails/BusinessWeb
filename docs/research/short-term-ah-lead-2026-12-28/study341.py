"""Fixed 2014 AH cohort. Trade the Shanghai leg only."""

import json
import sys
from hashlib import sha256

import numpy as np
import pandas as pd
from fetch341 import HERE
from panel341 import csv

sys.path.insert(0, str(HERE.parent / "short-term-preview-2026-12-27"))
import preview295 as lib

base = lib.base
TESTS = ["H", "F", "HQ", "FQ", "HV", "FV"]
EPS = 1e-10


def digest():
    files = [
        HERE / f
        for f in [
            "PLAN.md",
            "fetch341.py",
            "panel341.py",
            "study341.py",
            "pairs.csv",
            "pairs.csv.gz",
            "check.json.gz",
            "calendar.csv.gz",
        ]
    ]
    files += [
        lib.HERE / "preview295.py",
        lib.PRIOR / "study218.py",
        HERE.parent / "short-term-stake-block-2026-12-25/study216.py",
        base.HERE / "l185.py",
        base.EARLIER / "scan.py",
        base.EARLIER / "account.py",
        base.VOL / "l173.py",
        base.OLD / "engine.py",
    ]
    return sha256(b"".join(f.read_bytes() for f in files)).hexdigest()


def signals(a, h):
    return np.select(
        [(h > EPS) & (h - a >= 0.03 - EPS), (a > EPS) & (a - h >= 0.03 - EPS)],
        ["H", "F"],
        default="none",
    )


def prepare(m):
    allpairs = pd.read_csv(
        HERE / "pairs.csv.gz",
        dtype={"code": str, "hk": str},
        parse_dates=["date"],
        float_precision="round_trip",
    )
    allpairs["kind"] = signals(allpairs.araw, allpairs.hraw)
    allpairs["t"] = m.days.get_indexer(allpairs.date)
    allpairs["j"] = m.codes.get_indexer(allpairs.code)
    assert (
        allpairs.t.min() > 0
        and allpairs.j.min() >= 0
        and allpairs.t.max() + 32 <= m.last
    )
    allpairs["day"] = allpairs.date
    allpairs["buy"] = m.days[allpairs.t.to_numpy() + 1]
    allpairs["id"] = allpairs.code + "-" + allpairs.date.dt.strftime("%Y%m%d")
    z = allpairs[allpairs.kind != "none"].copy()
    z["weekend"] = False
    return z, allpairs


def enrich(m, e, pairs):
    t, j = e.t.to_numpy(), e.j.to_numpy()
    e["ret"] = m.c[t, j] / m.c[t - 1, j] - 1
    np.testing.assert_allclose(e.ret, e.aadj, atol=1e-12)
    e["overnight"] = m.o[t + 1, j] / m.c[t, j] - 1
    e["nextDay"] = m.c[t + 1, j] / m.o[t + 1, j] - 1
    e["closing"] = e.aclose
    e["ontime"] = e.status.eq(0) & (m.next_sell[t + 11, j] == t + 11)
    e["clean"] = (abs(e.araw - e.aadj) < 0.001) & (abs(e.hraw - e.hadj) < 0.001)
    for k in ["H", "F"]:
        e[k] = e.kind == k
        e[k + "Q"] = e[k] & (
            (e.hvolume >= 2 * e.hmed) if k == "H" else (e.avolume >= 2 * e.amed)
        )
        e[k + "V"] = e[k] & e.V
    peer = pairs[(pairs.kind == "none") & m.pool[pairs.t, pairs.j]].copy()
    days = peer.groupby("t", sort=False).indices
    idx = []
    for r in e.itertuples():
        if r.t not in days:
            continue
        cand = peer.iloc[days[r.t]]
        dist = (cand.araw - r.araw).abs()
        if dist.min() <= 0.01 + EPS:
            idx.append((r.id, dist[dist <= dist.min() + EPS].index[0]))
    p = peer.loc[[a[1] for a in idx], ["t", "j", "day", "code", "araw", "hraw"]].copy()
    p["id"] = [a[0] for a in idx]
    p = p.reset_index(drop=True)
    p["overnight"] = m.o[p.t + 1, p.j] / m.c[p.t, p.j] - 1
    legs = []
    for t, g in p.groupby("t", sort=False):
        gross, net, _, status = m.legs(t, g.j.to_numpy(), t + 11)
        legs.append(g.assign(gross=gross, net=net, status=status))
    peers = pd.concat(legs, ignore_index=True)
    for k in ("code", "net", "gross", "overnight", "araw"):
        e["other_" + k] = e.id.map(peers.set_index("id")[k])
    return e, peers


def describe(e, key):
    x = e[e[key]].dropna(subset=base.REFS)
    recent = x[x.day.dt.year >= 2020].groupby("day").mean(numeric_only=True)
    return {
        "recent": {
            "days": len(recent),
            **{col: base.avg(recent[col]) for col in ["net", *base.REFS]},
        },
        "t0": base.avg(x.groupby("day").ret.mean()),
        "gap": base.avg(x.groupby("day").overnight.mean().dropna()),
        "filled": int((x.status != 1).sum()),
        "dropTwo": base.avg(x.groupby("day").net.mean().sort_values().iloc[:-2]),
        "nVolume": int(x.V.sum()),
    }


def main():
    assert lib.CUT <= pd.Timestamp("2023-11-01") and lib.H == 10
    m = lib.Market()
    z, pairs = prepare(m)
    stats = {"all": len(pairs), "raw": z.kind.value_counts().to_dict()}
    print(stats, flush=True)
    csv(z, "selection")
    v, s = base.raw_tape(m)
    e = base.price(m, z, v, s).drop(columns=["A", "D", "U", "Q", "P0"])
    del v, s
    e, peers = enrich(m, e, pairs)
    csv(peers, "peers")
    csv(e, "events")
    ref = lib.l182.matrix(m, "ref_close")
    op = lib.l182.matrix(m, "open")
    print(e[TESTS].sum(), flush=True)
    results = {k: base.evaluate(m, e[e[k]]) for k in TESTS}
    orders, curves = {}, {}
    for k, p in lib.holm({k: r["p"] for k, r in results.items()}).items():
        x = e[e[k]]
        r = results[k]
        r.update(
            holm=p,
            checks=describe(e, k),
        )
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
        for key in ["account", "double", "delay"]:
            r[key].pop("cagr", None)
        r["watch"] = bool(
            r["screen"]
            and p <= 0.05
            and all((r["checks"]["recent"][ref] or 0) > 0 for ref in base.REFS)
            and all(
                r[a]["nav"] > 1e6 and not r[a]["end_positions"]
                for a in ["account", "delay"]
            )
        )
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
