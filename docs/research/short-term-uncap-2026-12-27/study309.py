"""L-309. Entry only after the first full session without the label."""

import json
import sys
from hashlib import sha256

import numpy as np
import pandas as pd

from sources309 import HERE

sys.path.insert(0, str(HERE.parent / "short-term-preview-2026-12-27"))
# isort: split
import preview295 as lib

base = lib.base
TESTS = list("ASXUDV")


def digest():
    paths = [
        HERE / f
        for f in [
            "PLAN.md",
            "roster.json",
            "check.json",
            "sources309.py",
            "fetch309.py",
            "pdf309.py",
            "study309.py",
            "pages.json.gz",
            "older.json.gz",
        ]
    ]
    paths.extend(
        [
            lib.HERE / "preview295.py",
            lib.PRIOR / "study218.py",
            HERE.parent / "short-term-stake-block-2026-12-25/study216.py",
            base.HERE / "l185.py",
            base.EARLIER / "scan.py",
            base.OLD / "engine.py",
        ]
    )
    return sha256(b"".join(p.read_bytes() for p in paths)).hexdigest()


def arrange(m):
    a = pd.DataFrame(json.loads((HERE / "roster.json").read_text()))
    check = json.loads((HERE / "check.json").read_text())
    a["V"] = a.id.map(
        lambda i: bool(check.get(i, {}).get("code") and check[i].get("context"))
    )
    a["day"] = pd.to_datetime(a.day)
    a["j"] = m.codes.get_indexer(a.code)
    a["t"] = m.days.get_indexer(a.day)
    a["weekend"] = False
    a["A"] = True
    a["S"] = a.kind == "摘帽"
    a["X"] = a.kind == "摘*摘帽"
    assert (
        (pd.to_datetime(a.decl) <= a.day).all()
        and (a.t >= 0).all()
        and a.t.max() + 32 <= m.last
    )
    a["reason"] = np.where(~(a.S | a.X), "restore", np.where(a.j < 0, "absent", "ok"))
    return a


def nearest(x, ind, other, k):
    d = (x - x[k]) ** 2
    style = d[:, :3].sum(axis=1)
    for ref in base.REFS:
        use = other & (ind == ind[k]) if ref == "industry" else other
        ok = np.flatnonzero(use)
        if len(ok) < 5:
            continue
        dist = d.sum(axis=1) if ref == "tape" else style
        yield ref, ok[np.argsort(dist[ok], kind="stable")[:5]]


def price(m, a):
    st = lib.l182.matrix(m, "is_st")
    live = (
        (lib.l182.matrix(m, "is_suspended") == 0)
        & (lib.l182.matrix(m, "volume") > 0)
        & (m.o > 0)
        & (m.c > 0)
    )
    n = np.cumsum(m.c > 0, axis=0, dtype=np.int16)
    rows = []
    peers = []
    for t, g in a.groupby("t"):
        valid = np.ones(len(m.codes), bool)
        for key, ok in [
            ("live", live[t]),
            ("st", st[t] == 0),
            ("prior", live[t - 5 : t].any(axis=0)),
            ("history", (m.c[t - 20] > 0) & (n[t] >= 120)),
            ("size", (m.ind[t] >= 0) & (m.cap[t] > 0)),
            ("amount", (m.amt[t] > 0) & (m.adv[t] >= 3e6)),
        ]:
            valid &= ok
            a.loc[g.index[(a.loc[g.index, "reason"] == "ok") & ~ok[g.j]], "reason"] = (
                key
            )
        ids = np.flatnonzero(valid)
        other = ~np.isin(ids, g.j)
        eligible = g.index[a.loc[g.index, "reason"] == "ok"]
        if not len(eligible):
            continue
        prev = t - 1 - np.argmax(live[t - 5 : t, ids][::-1], axis=0)
        close = m.c[prev, ids]
        ret = m.c[t, ids] / close - 1
        gap = m.o[t, ids] / close - 1
        x = np.column_stack(
            [
                np.log(m.cap[t, ids]),
                np.log(m.adv[t, ids]),
                m.c[t, ids] / m.c[t - 20, ids] - 1,
                ret,
                gap,
                np.log(m.amt[t, ids] / m.adv[t, ids]),
            ]
        ) / [np.log(5), np.log(3), 0.1, 0.015, 0.015, np.log(3)]
        assert np.isfinite(x).all()
        gross, net, stress, status = m.legs(t, ids, t + 11)
        late_g, late, _, _ = m.legs(t + 1, ids, t + 12)
        assert np.isfinite(gross + net + stress + late + late_g).all()
        for i in eligible:
            row = a.loc[i].to_dict()
            j = row["j"]
            k = np.searchsorted(ids, j)
            row.update(
                buy=m.days[t + 1],
                split=m.explore[j],
                prior=m.days[prev[k]],
                gap=gap[k],
                ret=ret[k],
                intraday=m.c[t, j] / m.o[t, j] - 1,
                U=ret[k] > 1e-10,
                D=ret[k] <= 1e-10,
                gross=gross[k],
                net=net[k],
                stress=stress[k],
                late_net=late[k],
                status=status[k],
            )
            for ref, p in nearest(x, m.ind[t, ids], other, k):
                row[ref] = net[k] - gross[p].mean()
                row[ref + "_late"] = late[k] - late_g[p].mean()
                row[ref + "_double"] = stress[k] - gross[p].mean()
                row[ref + "_both"] = net[k] - net[p].mean()
                row[ref + "_zero"] = (-1 if status[k] == 2 else net[k]) - np.where(
                    status[p] == 2, -1, gross[p]
                ).mean()
                for u in p:
                    peers.append(
                        {
                            "day": row["day"],
                            "code": row["code"],
                            "ref": ref,
                            "peer": m.codes[ids[u]],
                            "gross": gross[u],
                            "status": status[u],
                            "ret": ret[u],
                            "gap": gap[u],
                        }
                    )
            rows.append(row)
    return pd.DataFrame(rows), pd.DataFrame(peers)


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
    a = arrange(m)
    e, c = price(m, a)
    print(a.reason.value_counts(), e[TESTS].sum(), flush=True)
    csv(a, "selection")
    csv(e, "events")
    csv(c, "peers")
    ref = lib.l182.matrix(m, "ref_close")
    op = lib.l182.matrix(m, "open")
    out = {k: base.evaluate(m, e[e[k]]) for k in TESTS}
    orders, curves = {}, {}
    for k, p in lib.holm({k: r["p"] for k, r in out.items()}).items():
        r = out[k]
        z = e[e[k]]
        d = (
            z.dropna(subset=base.REFS)
            .groupby("day")[["gap", "intraday", "ret", "net", "stress"]]
            .mean()
        )
        r.update(
            holm=p,
            watch=bool(r["screen"] and p <= 0.05),
            path=d.mean().to_dict(),
            median=d.net.median(),
            positive=int((d.net > 0).sum()),
            early=d.net[d.index.year < 2021].mean(),
            recent=d.net[d.index.year >= 2021].mean(),
        )
        orders[k], curves[k], r["account"] = lib.account(m, z, ref, op)
        for name, delay, slip in [("base", 0, 1), ("delay", 1, 1), ("double", 0, 2)]:
            b = lib.simulate(m, z, ref, op, delay, slip)
            if name == "base":
                assert (
                    abs(b["nav"] - r["account"]["nav"]) < 1e-6
                    and b["counts"] == r["account"]["counts"]
                )
            else:
                r[name] = b
        print(k, r["dates"], r["net"], r["watch"], flush=True)
    csv(pd.concat(orders, names=["rule", "no"]).reset_index(), "orders")
    csv(pd.concat(curves, names=["rule", "date"]).reset_index(), "curves")
    (HERE / "results.json").write_text(
        json.dumps(
            {"hash": digest(), "last": str(m.days[m.last].date()), "tests": out},
            allow_nan=False,
            default=float,
            indent=2,
        )
        + "\n"
    )


if __name__ == "__main__":
    main()
