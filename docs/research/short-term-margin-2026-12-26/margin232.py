"""L-232. Month-end credit snapshots, matched stocks and cash-only accounts."""

import gzip
import json
import sys
from itertools import combinations, pairwise

import numpy as np
import pandas as pd

from fetch232 import CUT, HERE, schedule

sys.path.insert(0, str(HERE.parent / "short-term-volume-2026-12-25"))
# isort: split
import l173
from audit221 import scalar
from rebalance221 import Market, fee, lots, matrix

RULES = [f + s for f in "FPD" for s in "+-"]


def doubled(f):
    return (2 * f.rank(method="average")).to_numpy(dtype=np.int64)


def choose(score, sign):
    # Rows in ascending code order, stable under ties.
    return np.argsort(-score if sign == "+" else score, kind="stable")[:10]


def nearest(x, h, other):
    assert len(other) >= 5
    dist = ((x[other] - x[h]) ** 2).sum(axis=1)
    return other[np.lexsort((other, dist))[:5]]


def snapshot(m, t, v, sgn, f, prev):
    frame = f.join(prev.balance.rename("prev"), how="inner").sort_index()
    js = m.codes.get_indexer(frame.index)
    ok = (
        (js >= 0)
        & m.pool[t, js]
        & (m.amt[t, js] > 0)
        & (v[t, js] > 0)
        & (frame.balance.values > 0)
        & (frame.prev.values > 0)
    )
    js = js[ok]
    a = frame[ok].copy()
    a["j"] = js
    a["F"] = (a.balance - a.prev) / m.cap[t, js]
    a["P"] = a.buy / m.amt[t, js]
    a["Q"] = a.short_sell / v[t, js]
    a["D2"] = doubled(a.P) - doubled(a.Q)
    a["growth"] = (a.balance > a.prev).astype(int)
    a["positive"] = (a.buy > a.repay).astype(float).where(a.repay.notna())
    a["size"] = m.cap[t, js]
    a["adv"] = m.adv[t, js]
    a["r20"] = m.c[t, js] / m.c[t - 20, js] - 1
    a["r1"] = m.c[t, js] / m.close_ff[t - 1, js] - 1
    assert np.isfinite(a[["F", "P", "Q", "size", "adv", "r20", "r1"]]).all().all()
    hits, bases = l173.patterns(
        v[t - 10 : t + 1, js], sgn[t - 10 : t + 1, js], m.c[t - 59 : t + 1, js]
    )
    for k in [0, 2]:
        a[f"pattern{k}"] = np.where(bases[k], hits[k].astype(int), -1)
    return a


def audit_legs(m, t, a):
    i = t + 2
    js = a.j.values
    a["gap"] = m.o[i, js] / m.c[t, js] - 1
    err = 0.0
    for offset, cols in enumerate(
        [
            ["gross", "net", "stress", "status"],
            ["late_gross", "late", "late_stress", "late_status"],
        ]
    ):
        z = i + offset
        assert z + 25 <= m.last
        legs = m.legs(z - 1, js, z + 5)
        independent = np.array([scalar(m, j, z) for j in js])
        assert np.array_equal(legs[-1], independent[:, -1])
        delta = np.abs(independent - np.array(legs).T).max()
        assert delta < 1e-12
        err = max(err, delta)
        for col, values in zip(cols, legs, strict=True):
            a[col] = values
    return err


def select(a, meta):
    assert a.index.is_monotonic_increasing and a.index.is_unique
    x = doubled(a[["size", "adv", "r20", "r1"]])
    codes = a.index.to_numpy()
    diag = {
        **meta,
        "pool": len(a),
        "no_buy": (a.P == 0).mean(),
        "no_short": (a.Q == 0).mean(),
    }
    masks = {}
    records = []
    checks = []
    vals = a[["gross", "net", "late_gross"]].values
    for key in RULES:
        col = "D2" if key[0] == "D" else key[0]
        score = a[col].values
        pick = choose(score, key[1])
        masks[key] = set(pick)
        other = np.setdiff1d(np.arange(len(a)), pick)
        diag[key + "_zero"] = (score[pick] == 0).mean()
        diag[key + "_ties"] = int((score[other] == score[pick[-1]]).sum())
        base = vals[other].mean(0)
        for h in pick:
            match = nearest(x, h, other)
            row = {**meta, "code": codes[h], "rule": key, "A": "|".join(codes[match])}
            for label, values in [("A", vals[match].mean(0)), ("B", base)]:
                for k, value in zip(["gross", "net", "late"], values, strict=True):
                    row[label + "_" + k] = value
            records.append(row)
    for k, l in combinations(RULES, 2):
        diag[k + "_" + l] = len(masks[k] & masks[l])
    for k in (0, 2):
        p = a[f"pattern{k}"].values
        other = np.flatnonzero(p == 0)
        hit = np.flatnonzero(p == 1)
        diag[f"P{k}_n"] = len(hit)
        diag[f"P{k}_others"] = len(other)
        if not len(hit) or len(other) < 5:
            continue
        match = np.array([nearest(x, h, other) for h in hit])
        row = {**meta, "pattern": "P" + str(k), "hits": len(hit), "others": len(other)}
        for col in ["P", "growth", "positive"]:
            values = a[col].values
            for group, idx in [("hit", hit), ("A", match), ("B", other)]:
                row[col + "_" + group] = values[idx].mean()
        checks.append(row)
    return diag, records, checks


def portfolio(m, z):
    orders = {int(t) + 2: sorted(y.j) for t, y in z.groupby("t")}
    cash = nav = 1e6
    active = {}
    trades = []
    path = []
    skips = []
    for i in range(m.days.searchsorted("2013-01-01"), m.last + 1):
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


def collect(m):
    dates = schedule()
    raw = pd.read_csv(HERE / "inputs.csv.gz", dtype={"code": str})
    files = json.loads((HERE / "sources.json").read_text())
    assert len(files) == len({x["sha256"] for x in files}) == 258
    assert (
        sorted(raw.date.unique()) == dates
        and not raw.duplicated(["code", "date"]).any()
    )
    assert raw.repay.isna().equals(~raw.code.str.startswith("6"))
    raw["venue"] = np.where(raw.code.str.startswith("6"), "sh", "sz")
    groups = {
        k: x.set_index("code").drop(columns=["venue", "date"])
        for k, x in raw.groupby(["date", "venue"])
    }
    assert all(len(groups[f["day"], f["venue"]]) == f["count"] for f in files)
    v, sgn = l173.raw_tape(m)
    panels, records, coverage, checks = [], [], [], []
    day = m.days.strftime("%F")
    for prev, d in pairwise(dates):
        t = m.days.get_loc(d)
        assert day[t + 1][:7] != d[:7]
        pair = {
            k: snapshot(m, t, v, sgn, groups[d, k], groups[prev, k])
            for k in ("sh", "sz")
        }
        for k, a in pair.items():
            meta = {
                "month": d[:7],
                "venue": k,
                "signal": d,
                "t": t,
                "entry": day[t + 2],
                "planned": day[t + 7],
            }
            meta0 = {
                "source": len(groups[d, k]),
                "missing_codes": int(
                    (m.codes.get_indexer(groups[d, k].index) < 0).sum()
                ),
                "common": len(groups[d, k].index.intersection(groups[prev, k].index)),
            }
            if min(map(len, pair.values())) < 100:
                coverage.append({**meta, **meta0, "pool": len(a), "used": 0})
                continue
            delta = audit_legs(m, t, a)
            diag, events, patterns = select(a, meta)
            coverage.append({**diag, **meta0, "used": 1, "error": delta})
            panels.append(a.reset_index().assign(month=d[:7], venue=k))
            records.extend(events)
            checks.extend(patterns)
    panel = pd.concat(panels, ignore_index=True)
    events = pd.DataFrame(records).merge(
        panel[
            [
                "code",
                "venue",
                "month",
                "j",
                "gap",
                "gross",
                "net",
                "stress",
                "status",
                "late",
                "late_status",
            ]
        ],
        on=["code", "venue", "month"],
        validate="many_to_one",
        how="left",
    )
    assert (
        events.groupby(["rule", "month"]).size().eq(20).all()
        and events.net.notna().all()
    )
    for name, z in [("panel", panel), ("events", events)]:
        z.to_csv(
            HERE / (name + ".csv.gz"),
            index=False,
            compression={"method": "gzip", "mtime": 0, "compresslevel": 5},
        )
    for name, z in [("coverage", coverage), ("patterns", checks)]:
        pd.DataFrame(z).to_csv(HERE / (name + ".csv"), index=False)
    print(
        len(panel),
        len(events),
        len(checks),
        panel[["F", "P", "Q"]].describe(),
        flush=True,
    )
    return events


def main():
    assert CUT <= pd.Timestamp("2023-11-01")
    m = Market()
    assert m.days[-1] == pd.Timestamp("2023-10-31") < CUT
    m.last = len(m.days) - 1
    events = collect(m)
    m.ref, m.op = matrix(m, "ref_close"), matrix(m, "open")
    books = {key: portfolio(m, events[events.rule == key]) for key in RULES}
    (HERE / "books.json.gz").write_bytes(
        gzip.compress(
            (json.dumps(books, allow_nan=False, default=float) + "\n").encode(), mtime=0
        )
    )
    for k, b in books.items():
        print(k, b["summary"])


if __name__ == "__main__":
    main()
