"""L-217. Price observations are relative to T-35. Only diagnostics use T+ dates."""

import gzip
import hashlib
import json
import sys
from pathlib import Path

import numpy as np
import pandas as pd

HERE = Path(__file__).resolve().parent
OLDER = HERE.parent / "short-term-retest-2026-12-25"
VOL = HERE.parent / "short-term-volume-2026-12-25"
BLOCK = HERE.parent / "short-term-block-2026-12-25"
sys.path[:0] = list(map(str, [OLDER, VOL, BLOCK]))
from l173 import patterns, raw_tape
from l182 import matrix
from retest190 import CUT, Market, account, peer_mean
from stats190 import holm, summarize

EPS = 1e-10
RULES = ["2Q", "2N", "3Q", "3N"]
WIDTH = np.array([0.06, 0.03, 0.02, 0.05, np.log(5)])


def save(name, data):
    b = (
        json.dumps(
            data,
            ensure_ascii=False,
            indent=None if name.endswith(".gz") else 2,
            allow_nan=False,
            default=float,
        )
        + "\n"
    ).encode()
    (HERE / name).write_bytes(gzip.compress(b, mtime=0) if name.endswith(".gz") else b)


def between(x, i, j):
    k = np.arange(36)[:, None]
    return np.where((k > i) & (k < j), x, 0).max(axis=0)


def detect(x, v):
    """Both matrices are 36 x symbols. Missing volume denotes an invalid session."""
    assert x.shape == v.shape and len(x) == 36
    valid = np.isfinite(v).all(axis=0) & (v > 0).all(axis=0) & (x > 0).all(axis=0)
    c = x[34]
    p = x[:20].max(axis=0)
    keep = np.flatnonzero(
        valid
        & (c == x[30:35].min(axis=0))
        & (x[35] > c * (1 + EPS))
        & (c <= p * (0.92 + EPS))
    )
    x, v, p = x[:, keep], v[:, keep], p[keep]
    q = np.arange(len(keep))
    a = 24 - np.argmin(x[24:19:-1], axis=0)
    b = 29 - np.argmin(x[29:24:-1], axis=0)
    l, r, c = x[a, q], x[b, q], x[34]
    bounce = between(x, b, 34) / np.maximum(r, c)
    prev = between(x, a, b) / np.maximum(l, r)
    ok = (
        (r / p <= 0.92 + EPS)
        & (np.maximum(r, c) / np.minimum(r, c) <= 1.03 + EPS)
        & (bounce >= 1.02 - EPS)
    )
    # b is at least five sessions before c by construction.
    three = (
        (l / p <= 0.92 + EPS)
        & (np.maximum.reduce([l, r, c]) / np.minimum.reduce([l, r, c]) <= 1.03 + EPS)
        & (b - a >= 3)
        & (prev >= 1.02 - EPS)
    )
    va, vb, vc = v[a, q] + v[a - 1, q], v[b, q] + v[b - 1, q], v[33] + v[34]
    quiet = (vc < vb) & (~three | (vb < va))
    floor = np.where(three, np.minimum(l, r), r)
    info = {
        "a": 35 - a,
        "b": 35 - b,
        "ap": l / p,
        "bp": r / p,
        "cp": c / p,
        "cb": c / r,
        "tc": x[35] / c,
        "bounce": bounce,
        "prev": prev,
        "va": va,
        "vb": vb,
        "vc": vc,
        "floor": np.minimum(floor, c),
    }
    return keep[ok], three[ok], quiet[ok], {k: f[ok] for k, f in info.items()}


def peers(x, three, quiet):
    for i, row in enumerate(x):
        d = np.abs(x - row) / WIDTH
        j = np.flatnonzero(
            (three == three[i]) & (quiet != quiet[i]) & (d <= 1 + 1e-8).all(axis=1)
        )
        yield j[np.argsort(d[j].sum(axis=1), kind="stable")[:3]]


def breakdown(c, v, floor):
    ok = (np.isfinite(v) & (c > 0)).all(axis=0)
    broken = c < floor * (1 - EPS)
    return np.where(ok, np.where(broken.any(axis=0), broken.argmax(axis=0) + 1, 0), -1)


def collect(m, v, sgn):
    rows = []
    cal = m.days.strftime("%F")
    for t in np.flatnonzero((m.days >= "2010-01-04") & (m.days <= "2023-08-15")):
        pool = np.flatnonzero(m.pool[t])
        if not len(pool):
            continue
        idx, h, q, f = detect(m.c[t - 35 : t + 1, pool], v[t - 35 : t + 1, pool])
        if not len(idx):
            continue
        j = pool[idx]
        x = np.column_stack(
            [f["cp"], f["cb"], f["tc"], f["bounce"], np.log(m.cap[t, j])]
        )
        match = list(peers(x, h, q))
        g, n, s, status = m.legs(t, pool, t + 6)
        _, late, _, ls = m.legs(t + 1, j, t + 7)
        assert (
            np.isfinite(g + n + s).all()
            and np.isfinite(late).all()
            and (status < 3).all()
            and (ls < 3).all()
        )
        a, b = [peer_mean(y[t, pool], g)[idx] for y in (m.group, m.ind)]
        p2 = patterns(
            v[t - 10 : t + 1, j], sgn[t - 10 : t + 1, j], m.c[t - 59 : t + 1, j]
        )[0][2]
        up = (sgn[t, j] > 0) & (v[t, j] > v[t - 1, j])
        br = breakdown(m.c[t + 1 : t + 6, j], v[t + 1 : t + 6, j], f["floor"])
        for i, y in enumerate(match):
            pos = idx[i]
            rows.append(
                dict(
                    t=t,
                    j=j[i],
                    date=cal[t],
                    code=m.codes[j[i]],
                    rule=("3" if h[i] else "2") + ("Q" if q[i] else "N"),
                    **{k: z[i] for k, z in f.items()},
                    cap=m.cap[t, j[i]],
                    split=m.explore[j[i]],
                    P2=p2[i],
                    up=up[i],
                    breach=br[i],
                    gross=g[pos],
                    net=n[pos],
                    stress=s[pos],
                    late=late[i],
                    status=status[pos],
                    late_status=ls[i],
                    A=a[i],
                    B=b[i],
                    C=g[idx[y]].mean() if y.size else np.nan,
                    C_net=n[idx[y]].mean() if y.size else np.nan,
                    peers="|".join(m.codes[j[y]]),
                )
            )
    return pd.DataFrame(rows)


def replicate(f):
    checks = {}
    for k in RULES:
        z = f[
            (f.rule == k) & f.code.str.startswith("600") & f.date.str.startswith("2022")
        ].sort_values(["date", "code"])
        lines = "".join(f"{r.date},{r.code}\n" for r in z.itertuples())
        checks[k] = {
            "n": len(z),
            "sha256": hashlib.sha256(lines.encode()).hexdigest(),
            "gross": z.gross.mean(),
            "net": z.net.mean(),
        }
    return checks


def main():
    assert CUT <= pd.Timestamp("2023-11-01")
    m = Market()
    assert m.days[-1] < CUT
    print("loaded", m.days[m.last], flush=True)
    v, sgn = raw_tape(m)
    f = collect(m, v, sgn)
    del v, sgn
    print(f.rule.value_counts(), flush=True)
    save("check.json", replicate(f))
    f.to_csv(
        HERE / "events.csv.gz", index=False, compression={"method": "gzip", "mtime": 0}
    )
    m.open = matrix(m, "open")
    m.ref_close = matrix(m, "ref_close")
    accounts, paths, stats = {}, {}, {}
    f.date = pd.to_datetime(f.date)
    for k in RULES:
        z = f[f.rule == k]
        accounts[k], paths[k] = account(m, z)
        stats[k] = summarize(z, accounts[k], m.days)
        print(
            k, stats[k]["net"], accounts[k]["nav"], stats[k]["tests"]["C"], flush=True
        )
    for k, p in holm({k: r["p"] for k, r in stats.items()}).items():
        stats[k].update(holm=p, watch=bool(stats[k]["screen"] and p <= 0.05))
    save("accounts.json", accounts)
    save("paths.json.gz", paths)
    save("results.json", stats)


if __name__ == "__main__":
    main()
