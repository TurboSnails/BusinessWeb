"""Predeclared purchases after index news and after deletions take effect."""

import gzip
import json
import sys
from pathlib import Path

import numpy as np
import pandas as pd

HERE = Path(__file__).resolve().parent
BASE = HERE.parent / "short-term-events-2026-12-25"
BLOCK = HERE.parent / "short-term-block-2026-12-25"
sys.path[:0] = [str(BASE), str(BLOCK)]
from account import fee, lots
from l182 import matrix
from scan import CUT, Market

RULES = ["300I", "300O", "500I", "500O"]


def save(name, x):
    data = (
        json.dumps(
            x,
            indent=None if name.endswith(".gz") else 2,
            allow_nan=False,
            default=float,
        )
        + "\n"
    ).encode()
    (HERE / name).write_bytes(
        gzip.compress(data, mtime=0) if name.endswith(".gz") else data
    )


def csv(name, x):
    x.to_csv(
        HERE / (name + ".csv.gz"),
        index=False,
        compression={"method": "gzip", "mtime": 0},
    )


def calendar(days, a):
    i = days.searchsorted(a["announced"], side="right")
    d = days.searchsorted(a["ref"], side="right" if a["after"] else "left")
    if not a["first_session"]:
        assert days[d - int(a["after"])].strftime("%F") == a["ref"]
    assert d > i
    return i, d


def ranks(m, t, pool):
    f = pd.DataFrame(
        {
            "size": np.log(m.cap[t, pool]),
            "ret": m.c[t, pool] / m.c[t - 20, pool] - 1,
            "adv": np.log(m.adv[t, pool]),
        }
    )
    assert np.isfinite(f).all().all()
    return f.rank(method="average", pct=True).to_numpy()


def pick(x, i, others):
    dist = ((x[others] - x[i]) ** 2).sum(axis=1)
    # Average ranks are multiples of 0.5/N. Restore integer units before comparing.
    order = np.lexsort((others, np.rint(dist * (2 * len(x)) ** 2)))
    return others[order[:5]]


def collect(m, notices):
    events, legs, check = [], [], []
    for ann in notices:
        start, effective = calendar(m.days, ann)
        for idx, roster in ann["indices"].items():
            peer = ann["indices"].get("500" if idx == "300" else "300")
            for side, i in [("I", start), ("O", effective)]:
                t = i - 1
                key = idx + side
                pool = np.flatnonzero(m.pool[t])
                codes = m.codes[pool]
                meta = {
                    "rule": key,
                    "id": ann["id"],
                    "announced": ann["announced"],
                    "effective": m.days[effective].strftime("%F"),
                    "entry": m.days[i].strftime("%F"),
                    "exit": m.days[i + 5].strftime("%F"),
                    "t": t,
                    "uncertain": roster["uncertain"],
                }
                base = codes.get_indexer(roster["B"])
                b = base[base >= 0]
                listed = roster[side]
                keep = codes.get_indexer(listed)
                check.append(
                    {
                        **meta,
                        "listed": len(listed),
                        "eligible": int((keep >= 0).sum()),
                        "reserve": len(b),
                        "skip": " ".join(
                            c for c, h in zip(listed, keep, strict=True) if h < 0
                        ),
                        "skip_reserve": " ".join(
                            c for c, h in zip(roster["B"], base, strict=True) if h < 0
                        ),
                    }
                )
                if not (keep >= 0).any():
                    continue
                assert len(b) > 0
                others = np.flatnonzero(
                    ~codes.isin(roster["B"] + roster["I"] + roster["O"])
                )
                x = ranks(m, t, pool)
                g, n, s, st = m.legs(t, pool, i + 5)
                gl, nl, _, sl = m.legs(t + 1, pool, i + 6)
                assert (
                    np.isfinite(n + g + s + nl + gl).all()
                    and max(st.max(), sl.max()) < 3
                )
                used = set(b)
                for h in keep[keep >= 0]:
                    a = pick(x, h, others)
                    j = pool[h]
                    used.update(a)
                    used.add(h)
                    cross = (
                        "unknown"
                        if peer is None
                        else (
                            "switch"
                            if codes[h] in peer["I" if side == "O" else "O"]
                            else "other"
                        )
                    )
                    gap = (
                        m.o[i, j] / m.c[t, j] - 1
                        if m.amt[i, j] > 0 and m.o[i, j] > 0
                        else np.nan
                    )
                    v = effective - 1
                    vol = (
                        m.amt[v, j] / m.adv[v, j]
                        if m.amt[v, j] > 0 and m.adv[v, j] > 0
                        else np.nan
                    )
                    row = {
                        **meta,
                        "code": codes[h],
                        "j": j,
                        "cross": cross,
                        "gap": gap,
                        "ratio": vol,
                        "A": " ".join(codes[a]),
                        "B": " ".join(codes[b]),
                        "status": st[h],
                        "late_status": sl[h],
                        "gross": g[h],
                        "net": n[h],
                        "stress": s[h],
                        "late": nl[h],
                    }
                    for label, which in [("A", a), ("B", b)]:
                        row[label + "_gross"] = g[which].mean()
                        row[label + "_net"] = n[which].mean()
                        row[label + "_late"] = gl[which].mean()
                    events.append(row)
                for h in sorted(used):
                    legs.append(
                        {
                            **meta,
                            "j": pool[h],
                            "code": codes[h],
                            "gross": g[h],
                            "net": n[h],
                            "stress": s[h],
                            "status": st[h],
                            "late": nl[h],
                            "late_gross": gl[h],
                            "late_status": sl[h],
                        }
                    )
    return pd.DataFrame(events), pd.DataFrame(legs), pd.DataFrame(check)


def portfolio(m, z):
    orders = {int(t) + 1: sorted(y.j) for t, y in z.groupby("t")}
    cash = nav = 1e6
    active = {}
    trades = []
    path = []
    skips = []
    for i in range(m.days.searchsorted("2010-01-04"), m.last + 1):
        day = m.days[i].strftime("%F")
        choices = orders.get(i, [])
        budget = min(0.05 * nav, cash / max(len(choices), 1))
        for j in choices:
            code = m.codes[j]
            if j in active or not m.buy[i, j]:
                skips.append([day, code, "held" if j in active else "blocked"])
                continue
            limit = np.floor(m.ref[i, j] * 105 + 1e-6) / 100
            if m.op[i, j] > limit:
                skips.append([day, code, "cap"])
                continue
            qty = lots(budget, limit, code)
            if not qty:
                skips.append([day, code, "lot"])
                continue
            value = m.op[i, j] * qty
            cost = value * (1 + m.slip[i, j]) + fee(value, m.rb[i])
            assert cost <= budget + 1e-6
            cash -= cost
            active[j] = (i + 5, day, qty, cost, value / m.o[i, j])
        for j, (due, d, qty, cost, units) in list(active.items()):
            if i < due or m.next_sell[i, j] != i:
                continue
            value = units * m.o[i, j]
            proceeds = value * (1 - m.slip[i, j]) - fee(value, m.rs[i])
            cash += proceeds
            trades.append([d, day, m.codes[j], qty, cost, proceeds, i - due])
            del active[j]
        risk = sum(p[4] * m.close_ff[i, j] for j, p in active.items())
        nav = cash + risk
        assert cash >= -1e-6 and nav > 0
        path.append([day, cash, risk, nav])
    p = np.array([r[-1] for r in path])
    if not active:
        assert abs(1e6 + sum(t[5] - t[4] for t in trades) - p[-1]) < 0.01
    years = (pd.Timestamp(day) - pd.Timestamp(path[0][0])).days / 365.25
    summary = {
        "nav": nav,
        "cagr": (nav / 1e6) ** (1 / years) - 1,
        "dd": (p / np.maximum.accumulate(p) - 1).min(),
        "exposure": np.mean([r[2] / r[3] for r in path]),
        "closed": len(trades),
        "open": len(active),
        "skips": len(skips),
    }
    return {"summary": summary, "trades": trades, "skips": skips, "path": path}


def main():
    assert CUT <= pd.Timestamp("2023-11-01")
    m = Market()
    assert m.days[-1] < CUT and m.days[m.last] == pd.Timestamp("2023-09-28")
    events, legs, log = collect(m, json.loads((HERE / "notices.json").read_text()))
    for k, z in [("events", events), ("legs", legs), ("coverage", log)]:
        csv(k, z)
    m.ref, m.op = matrix(m, "ref_close"), matrix(m, "open")
    books = {k: portfolio(m, events[events.rule == k]) for k in RULES}
    save("books.json.gz", books)
    for k, x in books.items():
        print(k, x["summary"])


if __name__ == "__main__":
    main()
