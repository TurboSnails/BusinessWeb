"""L-239. Four prespecified price sequences with distinct volume requirements."""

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
from l173 import raw_tape
from l182 import matrix
from retest190 import CUT, Market, account, peer_mean
from stats190 import holm, summarize

RULES = "LMZR"
EPS = 1.0e-10
FEATS = ["ret1", "ret10", "ret20", "range20", "logcap"]
WIDTH = np.array([0.015, 0.04, 0.06, 0.06, np.log(5)])


def save(name, rows):
    if isinstance(rows, pd.DataFrame):
        raw = rows.to_csv(index=False)
    else:
        raw = (
            json.dumps(
                rows,
                ensure_ascii=False,
                indent=None if name.endswith("gz") else 2,
                default=lambda x: x.item(),
                allow_nan=False,
            )
            + "\n"
        )
    b = raw.encode()
    (HERE / name).write_bytes(gzip.compress(b, mtime=0) if name.endswith(".gz") else b)


def mixed(v, s):
    assert len(v) == len(s) == 11
    u, d = s[1:] > 0, s[1:] < 0
    nu, nd = u.sum(0), d.sum(0)
    ok = (nu >= 3) & (nd >= 3)
    p = (
        ok
        & (3 * (u & (v[1:] > v[:-1])).sum(0) >= 2 * nu)
        & (3 * (d & (v[1:] < v[:-1])).sum(0) >= 2 * nd)
    )
    p &= 10 * (v[1:] * u).sum(0) * nd >= 13 * (v[1:] * d).sum(0) * nu
    return ok, p


def masks(c, o, v, s, market):
    """Inputs are complete, 60 x names. Returns separate price and volume masks."""
    assert len(c) == 60 and c.shape == o.shape == v.shape == s.shape
    last2 = c[-1] / c[-2]
    early, p = mixed(v[-21:-10], s[-21:-10])
    late, q = mixed(v[-11:], s[-11:])
    before, a = mixed(v[-12:-1], s[-12:-1])
    floor = c[-20:].min(0)
    spread = c[-20:].max(0) / floor
    low = early & late & (spread <= 1.12 + EPS) & (c[-1] / c[:-20].max(0) <= 0.85 + EPS)
    pull = (
        (s[-4] > 0)
        & (c[-4] / o[-4] >= 1.03 - EPS)
        & (s[-3] < 0)
        & (s[-2] < 0)
        & (s[-1] > 0)
    )
    pull &= (
        (c[-3] / c[-4] < 1 - EPS)
        & (c[-2] / c[-3] < 1 - EPS)
        & (2 * c[-2] / (c[-4] + o[-4]) >= 1 - EPS)
        & (c[-1] / o[-2] > 1 + EPS)
    )
    sequence = (
        (v[-4] >= 1.5 * np.median(v[-24:-4], axis=0))
        & (v[-3] < v[-4])
        & (v[-2] < v[-3])
        & (v[-1] > v[-2])
    )
    med = np.median(v[-21:-1], axis=0)
    stall = before & (s[-1] > 0) & (abs(last2 - 1) <= 0.01 + EPS)
    resist = (
        (market <= -0.015 + EPS)
        & (s[-3] < 0)
        & (abs(c[-3] / c[-4] - 1) <= 0.01 + EPS)
        & (s[-1] > 0)
        & (c[-1] / np.maximum(c[-3], c[-2]) > 1 + EPS)
    )
    turn = (
        (v[-3] <= 0.75 * np.median(v[-23:-3], axis=0))
        & (v[-1] >= 1.5 * med)
        & (v[-1] > v[-2])
    )
    return {
        "L": (low, p & q),
        "M": (pull, sequence),
        "Z": (stall, a & (v[-1] >= 2 * med)),
        "R": (resist, turn),
    }, spread


def match(x, price, vol):
    other = np.flatnonzero(price & ~vol)
    for i in np.flatnonzero(price & vol):
        dist = np.abs(x[other] - x[i]) / WIDTH
        j = np.flatnonzero((dist <= 1 + 1e-8).all(1))
        yield i, other[j[np.argsort(dist[j].sum(1), kind="stable")[:3]]]


def collect(m, v, s):
    live = np.isfinite(v) & (m.o > 0) & (m.c > 0)
    counts = np.zeros(m.c.shape[1], dtype=np.int32)
    rows, links, size = [], [], []
    dates = m.days.strftime("%F")
    for t in range(len(m.days)):
        counts += live[t]
        if t >= 60:
            counts -= live[t - 60]
        if dates[t] < "2010-01-04":
            continue
        if dates[t] > "2023-08-15":
            break
        pool = np.flatnonzero(m.pool[t])
        pos = np.flatnonzero(counts[pool] == 60)
        if not len(pos):
            continue
        j = pool[pos]
        d = t - 2
        ids = np.flatnonzero(m.pool[d] & live[d] & live[d - 1])
        market = (m.c[d, ids] / m.c[d - 1, ids] - 1).mean() if len(ids) else np.nan
        c, o, vol, sgn = (y[t - 59 : t + 1, j] for y in (m.c, m.o, v, s))
        screens, spread = masks(c, o, vol, sgn, market)
        x = np.column_stack(
            [c[-1] / c[-k - 1] - 1 for k in (1, 10, 20)] + [spread, np.log(m.cap[t, j])]
        )
        hits = []
        for key, (price, activity) in screens.items():
            use = price & activity
            size.append(
                (dates[t], key, len(pool), len(j), market, price.sum(), use.sum())
            )
            if use.any():
                hits.extend((key, i, y) for i, y in match(x, price, activity))
        if not hits:
            continue
        g, n, stress, status = m.legs(t, pool, t + 6)
        a, b = (peer_mean(y[t, pool], g)[pos] for y in (m.group, m.ind))
        ix = np.array([i for _, i, _ in hits])
        _, late, _, ls = m.legs(t + 1, j[ix], t + 7)
        assert (
            np.isfinite(g + n + stress).all()
            and np.isfinite(late).all()
            and (status < 3).all()
            and (ls < 3).all()
        )
        for z, (key, i, y) in enumerate(hits):
            idx = pos[i]
            ident = (dates[t], key, m.codes[j[i]])
            rows.append(
                (
                    *ident,
                    t,
                    j[i],
                    m.explore[j[i]],
                    *x[i],
                    g[idx],
                    n[idx],
                    stress[idx],
                    late[z],
                    status[idx],
                    ls[z],
                    a[i],
                    b[i],
                    g[pos[y]].mean() if y.size else np.nan,
                    n[pos[y]].mean() if y.size else np.nan,
                    len(y),
                )
            )
            for k in y:
                links.append((*ident, m.codes[j[k]], *x[k], g[pos[k]], n[pos[k]]))
        if t % 500 == 0:
            print(dates[t], len(rows), flush=True)
    cols = ["date", "rule", "code"]
    save(
        "daily.csv.gz",
        pd.DataFrame(
            size,
            columns=["date", "rule", "pool", "complete", "market", "price", "signal"],
        ),
    )
    save(
        "pairs.csv.gz",
        pd.DataFrame(links, columns=cols + ["peer", *FEATS, "gross", "net"]),
    )
    f = pd.DataFrame(
        rows,
        columns=cols
        + [
            "t",
            "j",
            "split",
            *FEATS,
            "gross",
            "net",
            "stress",
            "late",
            "status",
            "late_status",
            "A",
            "B",
            "C",
            "C_net",
            "peers",
        ],
    )
    assert not f.duplicated(cols).any()
    save("events.csv.gz", f)
    return f


def replicate(f):
    r = {}
    for key in RULES:
        z = f[
            f.code.str.startswith("600")
            & f.date.str.startswith("2022")
            & (f.rule == key)
        ].sort_values(["date", "code"])
        data = "".join(f"{a.date},{a.code}\n" for a in z.itertuples())
        r[key] = {
            "n": len(z),
            "sha256": hashlib.sha256(data.encode()).hexdigest(),
            "gross": z.gross.mean() if len(z) else None,
            "net": z.net.mean() if len(z) else None,
        }
    save("check.json", r)


def preflight(d):
    """Abort on unsupported samples before L-190 can compare missing statistics."""
    if not np.isfinite(d).all() or d.empty:
        raise ValueError("No usable observations")
    if not (d.index.min().year < 2017 <= d.index.max().year):
        raise ValueError("Missing comparison segment")
    if d.max() - d.min() <= 64 * np.finfo(float).eps * max(1.0, d.abs().max()):
        raise ValueError("Degenerate daily comparison")


def checked_summary(f, account_stats, cal):
    if (
        f.date.nunique() <= 10
        or not np.isfinite(f[["net", "gross", "stress", "late"]]).all().all()
        or f.status.eq(1).all()
    ):
        raise ValueError("Insufficient events or missing leg returns")
    for k in ("A", "B", "C", "C_net"):
        preflight((f.net - f[k]).groupby(f.date).mean().dropna())
    out = summarize(f, account_stats, cal)
    for r in out["tests"].values():
        for field in ("t_hac", "p_boot", "pre", "post"):
            if r[field] is None or not np.isfinite(r[field]):
                raise ValueError("Undefined statistic")
    return out


def missing_reference(m, f):
    """Also count overlap with planned, stressed and potential delayed exit dates."""
    gaps = (m.open > 0) & (m.o > 0) & ~(m.ref_close > 0)
    out = {}
    for k in RULES:
        x = f[f.rule == k]
        t = x.t.to_numpy()
        j = x.j.to_numpy()
        span = gaps[t[:, None] + np.arange(1, 28), j[:, None]]
        out[k] = {
            "entry": span[:, 0].sum(),
            "exit": span[:, 5].sum(),
            "any27": span.any(1).sum(),
        }
    idx = np.flatnonzero((m.days >= "2010-01-04") & (m.days <= "2023-08-15"))
    possible = np.zeros_like(gaps)
    for offset in range(1, 28):
        possible[idx + offset] |= m.pool[idx]
    out["all_pool_windows"] = np.count_nonzero(gaps & possible)
    save("reference.json", out)


def main():
    assert CUT <= pd.Timestamp("2023-11-01")
    m = Market()
    assert m.days[-1] < CUT and m.codes.is_monotonic_increasing
    v, s = raw_tape(m)
    print("tape", m.days[m.last], flush=True)
    f = collect(m, v, s)
    del v, s
    replicate(f)
    print(f.groupby("rule").size(), flush=True)
    m.open = matrix(m, "open")
    m.ref_close = matrix(m, "ref_close")
    missing_reference(m, f)
    acct, paths, out = {}, {}, {}
    f.date = pd.to_datetime(f.date)
    for k in RULES:
        z = f[f.rule == k]
        acct[k], paths[k] = account(m, z)
        out[k] = checked_summary(z, acct[k], m.days)
        print(k, out[k]["net"], out[k]["tests"]["C"], acct[k]["cagr"], flush=True)
    for k, p in holm({k: r["p"] for k, r in out.items()}).items():
        out[k].update(holm=float(p), watch=bool(p <= 0.05 and out[k]["screen"]))
    save("accounts.json", acct)
    save("paths.json.gz", paths)
    save("results.json", out)


if __name__ == "__main__":
    main()
