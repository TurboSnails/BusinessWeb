"""L-190. Detect on closing data, delay every entry to the next open."""

import gzip
import hashlib
import json
import sys
from collections import defaultdict
from pathlib import Path

import numpy as np
import pandas as pd

HERE = Path(__file__).resolve().parent
BASE = HERE.parent / "short-term-events-2026-12-25"
sys.path.insert(0, str(BASE))
from account import fee, lots
from scan import CUT, Market, peer_mean, store

RULES = ["HQ", "HN", "RQ", "RN"]
EPS = 1e-10


def save(name, data):
    (HERE / name).write_text(json.dumps(data, ensure_ascii=False, indent=2, allow_nan=False) + "\n")


def enrich(m):
    assert CUT <= pd.Timestamp("2023-11-01")
    raw = pd.read_parquet(
        store.market_dir("cn") / "prices.parquet",
        columns=["code", "date", "high", "low", "open", "close", "ref_close", "volume", "is_suspended"],
        filters=[("date", ">=", m.days[0]), ("date", "<", CUT)],
    )
    i, j = m.days.get_indexer(raw.date), m.codes.get_indexer(raw.code)
    assert min(i) >= 0 and min(j) >= 0
    for col in ["high", "low", "open", "close", "volume", "ref_close"]:
        a = np.full(m.c.shape, np.nan)
        a[i, j] = raw[col].to_numpy(float)
        setattr(m, col, a)
    m.volume[i[raw.is_suspended.fillna(True)], j[raw.is_suspended.fillna(True)]] = np.nan
    del raw, i, j
    m.volume[~((m.volume > 0) & (m.close > 0) & (m.open > 0))] = np.nan
    m.vmed = pd.DataFrame(m.volume).rolling(20, min_periods=15).median().shift().to_numpy()


def decide(c, l, v, w):
    # Rows 0,1,2,3 correspond to I..T. Prices already in adjusted units.
    rel = c / w
    test = (c[-1] / c[0] < 1 - EPS) & ((l[1:] / w).min(axis=0) <= 1.01 + EPS)
    ok = (rel[0] > 1 + EPS) & (rel[-1] >= 1 - EPS) & test
    held = (rel[1:-1] >= 1 - EPS).all(axis=0)
    quiet = (v[1:].mean(axis=0) / v[0] <= 0.60 + EPS) & (v[-1] < v[-2])
    return ok, held, quiet


def signals(m, t):
    i = t - 3
    eligible = np.flatnonzero(m.pool[t])
    j = eligible[
        (m.close[i, eligible] > m.open[i, eligible])
        & (m.c[i, eligible] / m.c[i - 1, eligible] >= 1.03 - EPS)
        & (m.c[i - 1, eligible] > 0)
        & (m.volume[i, eligible] >= 1.5 * m.vmed[i, eligible])
    ]
    dates = slice(i, t + 1)
    c = m.c[dates, j]
    raw = m.close[dates, j]
    low = m.low[dates, j]
    v = m.volume[dates, j]
    w = m.amt[i, j] / v[0]
    peak = (w >= m.low[i, j] - 0.01 - 1e-9) & (w <= m.high[i, j] + 0.01 + 1e-9) & (w > 0)
    valid = peak & np.isfinite(v).all(axis=0) & (c > 0).all(axis=0)
    valid &= ((low[1:] > 0) & (low[1:] <= np.minimum(raw[1:], m.open[dates, j][1:]))).all(axis=0)
    adj = c / raw
    wa = w * adj[0]
    ok, held, quiet = decide(c, low * adj, v, wa)
    pos = np.flatnonzero(valid & ok)
    return (
        j[pos],
        held[pos],
        quiet[pos],
        np.column_stack(
            [c[0] / m.c[i - 1, j] - 1, c[-1] / c[0] - 1, c[-1] / wa - 1, np.log(m.cap[t, j])]
        )[pos],
        w[pos],
        (v[1:].mean(axis=0) / v[0])[pos],
        len(j),
        int((~peak & np.isfinite(v[0])).sum()),
    )


def peers(features, h, q):
    width = np.array([0.02, 0.015, 0.01, np.log(4)])
    for i, z in enumerate(features):
        dist = np.abs(z - features) / width
        ok = np.flatnonzero((h == h[i]) & (q != q[i]) & (dist <= 1 + 1e-8).all(axis=1))
        yield ok[np.argsort(dist[ok].sum(axis=1), kind="stable")[:3]]


def collect(m):
    out = []
    total = bad = 0
    for t in np.flatnonzero((m.days >= "2010-01-04") & (m.days <= "2023-08-15")):
        j, h, q, x, w, ratio, n, b = signals(m, t)
        total += n
        bad += b
        if not len(j):
            continue
        pool = np.flatnonzero(m.pool[t])
        g, net, stress, st = m.legs(t, pool, t + 6)
        _, late, _, sl = m.legs(t + 1, j, t + 7)
        assert np.isfinite(g + net + stress).all() and np.isfinite(late).all()
        positions = np.searchsorted(pool, j)
        a, b = [peer_mean(group[t, pool], g)[positions] for group in (m.group, m.ind)]
        for r, match in enumerate(peers(x, h, q)):
            ix = positions[r]
            other = positions[match]
            out.append(
                (
                    t,
                    j[r],
                    m.days[t].strftime("%F"),
                    m.codes[j[r]],
                    ("H" if h[r] else "R") + ("Q" if q[r] else "N"),
                    *x[r, :3],
                    m.cap[t, j[r]],
                    w[r],
                    ratio[r],
                    g[ix],
                    net[ix],
                    stress[ix],
                    late[r],
                    int(st[ix]),
                    int(sl[r]),
                    a[r],
                    b[r],
                    g[other].mean() if len(match) else np.nan,
                    net[other].mean() if len(match) else np.nan,
                    "|".join(m.codes[j[match]]),
                )
            )
    f = pd.DataFrame(
        out,
        columns=[
            "t",
            "j",
            "date",
            "code",
            "rule",
            "impulse",
            "pullback",
            "above",
            "cap",
            "vwap",
            "volume_ratio",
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
            "pairs",
        ],
    )
    assert not f.duplicated(["date", "code"]).any() and f.status.max() < 3 and f.late_status.max() < 3
    print("initial, W rejected, final:", total, bad, len(f), flush=True)
    save(
        "audit.json",
        {
            "initial": total,
            "vwap_rejected": bad,
            "events": len(f),
            "last_account": str(m.days[m.last].date()),
        },
    )
    (HERE / "events.csv.gz").write_bytes(gzip.compress(f.to_csv(index=False).encode(), mtime=0))
    return f


def replicate(f):
    checks = {}
    for k in RULES:
        z = f[(f.rule == k) & f.code.str.startswith("600") & f.date.str.startswith("2022")].sort_values(
            ["date", "code"]
        )
        lines = "".join(f"{r.date},{r.code}\n" for r in z.itertuples())
        checks[k] = {
            "n": len(z),
            "sha256": hashlib.sha256(lines.encode()).hexdigest(),
            "gross": z.gross.mean(),
            "net": z.net.mean(),
        }
    save("check.json", checks)
    return checks


def account(m, events):
    orders = {
        t + 1: x.j.to_numpy()[np.lexsort((x.j, -m.adv[t, x.j]))[:5]] for t, x in events.groupby("t")
    }
    cash = nav = 1e6
    positions = {}
    trades = []
    path = []
    missed = defaultdict(int)
    for i in range(m.days.searchsorted("2010-01-04"), m.last + 1):
        picks = orders.get(i, [])
        budget = min(nav * 0.03, cash / max(len(picks), 1))
        day = m.days[i].strftime("%F")
        for j in picks:
            if j in positions or not m.buy[i, j]:
                missed["held_or_unavailable"] += 1
                continue
            cap = np.floor(m.ref_close[i, j] * 105 + 1e-6) / 100
            if m.open[i, j] > cap:
                missed["over_limit"] += 1
                continue
            qty = lots(budget, cap, m.codes[j])
            if not qty:
                missed["no_lot"] += 1
                continue
            val = qty * m.open[i, j]
            paid = val * (1 + m.slip[i, j]) + fee(val, m.rb[i])
            assert paid <= budget + 1e-6
            cash -= paid
            positions[j] = (i + 5, val / m.o[i, j], paid, day, qty)
        for j, (due, units, paid, start, qty) in list(positions.items()):
            if i < due or m.next_sell[i, j] != i:
                continue
            val = units * m.o[i, j]
            received = val * (1 - m.slip[i, j]) - fee(val, m.rs[i])
            cash += received
            trades.append([m.codes[j], start, day, qty, paid, received, int(i - due)])
            del positions[j]
        exposure = sum(pos[1] * m.close_ff[i, j] for j, pos in positions.items())
        nav = cash + exposure
        assert nav > 0 and cash >= -1e-6
        path.append([day, cash, exposure, nav])
    if not positions:
        assert abs(cash - 1e6 - sum(r[5] - r[4] for r in trades)) < 0.01
    v = np.array([r[3] for r in path])
    years = (pd.Timestamp(path[-1][0]) - pd.Timestamp(path[0][0])).days / 365.25
    return {
        "orders": sum(map(len, orders.values())),
        "closed": len(trades),
        "open": len(positions),
        "missed": dict(missed),
        "nav": nav,
        "cagr": (nav / 1e6) ** (1 / years) - 1,
        "maxdd": (v / np.maximum.accumulate(v) - 1).min(),
        "exposure": np.mean([r[2] / r[3] for r in path]),
    }, {"trades": trades, "path": path}


def main():
    m = Market()
    print("market loaded", flush=True)
    enrich(m)
    print("volume ready", flush=True)
    f = collect(m)
    print(replicate(f), flush=True)
    stats = {}
    paths = {}
    for k in RULES:
        z = f[f.rule == k]
        stats[k], paths[k] = account(m, z)
        print(k, len(z), stats[k], flush=True)
    save("accounts.json", stats)
    (HERE / "paths.json.gz").write_bytes(
        gzip.compress(json.dumps(paths, allow_nan=False, separators=(",", ":")).encode(), mtime=0)
    )


if __name__ == "__main__":
    main()
