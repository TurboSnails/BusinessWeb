"""L-218. Entry after the reaction day, no future data in peer selection."""

import sys
from collections import Counter

import numpy as np
import pandas as pd

from fetch218 import END, HERE, write
from source218 import classify, records, related, rows

PRIOR = HERE.parent / "short-term-stake-block-2026-12-25"
sys.path.insert(0, str(PRIOR))
from study216 import CUT, H, Market, account, base, holm, l182, simulate

RULES = "ARWGFU"
WIDTH = np.array([0.015, 0.015, 0.10, np.log(5), np.log(3)])
EPS = 1e-10


def arrange(m):
    raw = rows()
    allid = {r["id"]: r for r in raw}
    assert all(allid[r["id"]] == r for r in raw)
    z = pd.DataFrame(records().values())
    z["date"] = pd.to_datetime(z.date)
    assert z.date.min() >= pd.Timestamp("2010-01-01") and z.date.max() <= pd.Timestamp(
        END
    )
    z["t"] = m.days.searchsorted(z.date)
    z["j"] = m.codes.get_indexer(z.code)
    audit = {
        "raw": len(raw),
        "unique": len(allid),
        "reasons": Counter(classify(r) for r in allid.values()),
        "absent": int((z.j < 0).sum()),
    }
    z = (
        z[z.j >= 0]
        .sort_values(["date", "id"])
        .drop_duplicates(["j", "t"])
        .reset_index(drop=True)
    )
    audit["distinct"] = len(z)
    z["day"] = m.days[z.t]
    z["weekend"] = z.day != z.date
    z["buy"] = m.days[z.t + 1]
    assert (
        (z.date > m.days[z.t - 1]) & (z.date <= z.day) & (z.day < z.buy)
    ).all() and z.t.max() + 32 <= m.last
    return z, audit


def rules(ret, gap, rel, other):
    resilient = rel >= -EPS
    low = gap <= -0.02 + EPS
    recovered = ret >= gap / 2 - EPS
    return {
        "A": np.ones(len(ret), bool),
        "R": resilient,
        "W": ~resilient,
        "G": low & recovered,
        "F": low & ~recovered,
        "U": resilient & ~other,
    }


def choose(x, i, allowed):
    dist = np.abs(x - x[i]) / WIDTH
    candidates = np.flatnonzero(allowed & (dist <= 1 + 1e-8).all(axis=1))
    return candidates[np.argsort(dist[candidates].sum(axis=1), kind="stable")[:3]]


def extra(m, e, z, v, s):
    e = e.drop(columns=["D", "U", "Q", "P0"])
    t = e.t.to_numpy()
    j = e.j.to_numpy()
    p = m.c[t - 1, j]
    e["gap"] = m.o[t, j] / p - 1
    e["intraday"] = m.c[t, j] / m.o[t, j] - 1
    e["ret"] = m.c[t, j] / p - 1
    e["overnight"] = m.o[t + 1, j] / m.c[t, j] - 1
    e["other"] = e.title.map(related)
    for k, y in rules(e.ret, e.gap, e.relative, e.other).items():
        e[k] = y
    e["priorV"] = [
        bool(base.pattern(m, v, s, k - 1, np.array([i]))[1][0])
        for k, i in zip(t, j, strict=True)
    ]
    for a, name in [(0, "fullV"), (1, "prior_valid")]:
        e[name] = np.isfinite(v[t[:, None] - a - np.arange(11), j[:, None]]).all(axis=1)
    controls = []
    for day, g in e.groupby("t"):
        ids = np.flatnonzero(
            m.pool[day]
            & np.isfinite(v[day])
            & np.isfinite(v[day - 1])
            & (m.c[day - 1] > 0)
        )
        exclude = z.loc[z.t == day, "j"].to_numpy()
        prev = m.c[day - 1, ids]
        with np.errstate(divide="ignore", invalid="ignore"):
            x = np.column_stack(
                [
                    m.o[day, ids] / prev,
                    m.c[day, ids] / prev,
                    prev / m.c[day - 21, ids],
                    np.log(m.cap[day, ids]),
                    np.log(m.amt[day, ids] / m.adv[day, ids]),
                ]
            )
        allowed = ~np.isin(ids, exclude) & np.isfinite(x).all(axis=1)
        for i, row in g.iterrows():
            pos = np.searchsorted(ids, row.j)
            assert ids[pos] == row.j and not allowed[pos]
            match = choose(x, pos, allowed) if np.isfinite(x[pos]).all() else []
            if not len(match):
                continue
            _, n, _, status = m.legs(day, ids[match], day + 1 + H)
            assert (status < 3).all() and np.isfinite(n).all()
            for q, k in enumerate(match):
                controls.append(
                    dict(
                        id=row.id,
                        peer=m.codes[ids[k]],
                        net=n[q],
                        status=status[q],
                        **dict(
                            zip(
                                [
                                    "gap_diff",
                                    "ret_diff",
                                    "prev_diff",
                                    "size_diff",
                                    "vol_diff",
                                ],
                                x[pos] - x[k],
                                strict=True,
                            )
                        ),
                    )
                )
    c = pd.DataFrame(controls)
    e["peer_net"] = e.id.map(c.groupby("id").net.mean())
    e["peer_n"] = e.id.map(c.groupby("id").size()).fillna(0).astype(int)
    return e, c


def summary(x, cal):
    q = x.dropna(subset=["peer_net"])
    daily = q.groupby("day")[["net", "peer_net"]].mean()
    diff = daily.net - daily.peer_net
    r = base.boot(diff, pd.Series(1.0, index=diff.index), cal, H)
    r.update(
        n=len(q),
        coverage=len(q) / len(x),
        own=daily.net.mean(),
        control=daily.peer_net.mean(),
    )
    return r


def avg(x):
    if not len(x):
        return {"n": 0}
    d = x.groupby("day")[["gross", "net", "ret", "gap", "intraday", "overnight"]].mean()
    return dict(n=len(x), days=len(d), **d.mean().to_dict())


def audit(x, cal):
    daily = x.groupby("day").net.mean()
    z = {
        "peers": summary(x, cal),
        "drop3": daily.sort_values().iloc[:-3].mean(),
        "all": avg(x),
        "non_session": avg(x[x.weekend]),
        "session": avg(x[~x.weekend]),
        "linked": avg(x[x.other]),
        "plain": avg(x[~x.other]),
    }
    for key, valid in [("V", "fullV"), ("priorV", "prior_valid")]:
        z[key] = avg(x[x[valid] & x[key]])
        z["no_" + key] = avg(x[x[valid] & ~x[key]])
    return z


def output(f, k):
    f.to_csv(
        HERE / (k + ".csv.gz"), index=False, compression={"method": "gzip", "mtime": 0}
    )


def main():
    assert CUT <= pd.Timestamp("2023-11-01") and H == 10
    m = Market()
    assert m.days[-1] < CUT
    z, checks = arrange(m)
    print(checks, flush=True)
    v, s = base.raw_tape(m)
    e, c = extra(m, base.price(m, z, v, s), z, v, s)
    del v, s
    output(e, "events")
    output(c, "controls")
    print(e[list(RULES)].sum(), flush=True)
    ref = l182.matrix(m, "ref_close")
    op = l182.matrix(m, "open")
    tests = {k: base.evaluate(m, e[e[k]]) for k in RULES}
    orders, curves = {}, {}
    for k, p in holm({k: r["p"] for k, r in tests.items()}).items():
        r = tests[k]
        x = e[e[k]]
        r.update(holm=p, watch=bool(r["screen"] and p <= 0.05), audit=audit(x, m.days))
        orders[k], curves[k], r["account"] = account(m, x, ref, op)
        sim = simulate(m, x, ref, op)
        assert (
            abs(sim["nav"] - r["account"]["nav"]) < 1e-6
            and sim["counts"] == r["account"]["counts"]
        )
        print(
            k,
            r["n"],
            r["dates"],
            r["net"],
            r["audit"]["peers"]["mean"],
            p,
            sim["nav"],
            flush=True,
        )
    output(pd.concat(orders, names=["rule", "no"]).reset_index(), "orders")
    output(pd.concat(curves, names=["rule", "date"]).reset_index(), "curves")
    write(
        "results.json",
        {"checks": checks, "tests": tests, "last": str(m.days[m.last].date())},
    )


if __name__ == "__main__":
    main()
