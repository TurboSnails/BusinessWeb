"""R5 only. Reconcile immutable orders, estimate exposure, never generate candidates."""

import sys
from collections import defaultdict
from functools import lru_cache
from pathlib import Path
from statistics import mean

import numpy as np
import pandas as pd

HERE = Path(__file__).resolve().parent
SRC = HERE.parent / "short-term-cb-decisions-2026-12-25"
sys.path.insert(0, str(SRC))
from events209 import DS, IX, eligible, m, market, read
from trade209 import FEE, trade

CUT = "2023-11-01"
FIELDS = ["first", "parity", "rerating", "lastgap"]
EXTRA = [
    "early",
    "early_parity",
    "early_rerating",
    "premium_0",
    "premium_1",
    "premium_4",
    "change",
    "inner",
    "scale",
    "initial",
]


def prices():
    snap = read(m.SNAP)
    result = {}
    for k, z in snap["cb_daily_cols"].items():
        result[k] = {
            snap["dates"][i]: p / 100
            for i, p in zip(np.cumsum(z["d"]), m.unpack(z["p"]), strict=True)
            if p and p > 0
        }
    return result


def stocks(codes):
    f = pd.read_parquet(
        HERE.parents[2] / "research-py/factor-data/cn/prices.parquet",
        filters=[
            ("date", ">=", pd.Timestamp("2019-01-01")),
            ("date", "<", pd.Timestamp(CUT)),
            ("code", "in", sorted(codes)),
        ],
        columns=["date", "code", "open", "close", "is_suspended", "volume"],
    )
    assert f.date.max() < pd.Timestamp(CUT)
    f = f[(~f.is_suspended) & (f.volume > 0) & (f.open > 0) & (f.close > 0)]
    f["day"] = f.date.dt.strftime("%Y-%m-%d")
    assert not f.duplicated(["code", "day"]).any()
    return {(r.code, r.day): (r.open, r.close) for r in f.itertuples()}


def constant(cp, ds):
    return bool(ds and cp.get(ds[0]) and all(cp.get(d) == cp[ds[0]] for d in ds))


def split(o, c, l, s, v, w):
    return {
        "first": c / o - 1,
        "parity": c / o * (w / v - 1),
        "rerating": (l - c * w / v) / o,
        "lastgap": (s - l) / o,
    }


def opening(b, u):
    # P(-1), O(0), C(0), C(4), O(5), in both markets.
    out = {}
    for name, i, j in [
        ("before", 0, 1),
        ("first", 1, 2),
        ("middle", 2, 3),
        ("final", 3, 4),
        ("whole", 1, 4),
    ]:
        basis = b[0] if i == 0 else b[1]
        g = (b[j] - b[i]) / basis
        r = b[i] / basis * (u[j] / u[i] - 1)
        out[name + "_stock"] = r
        out[name + "_revalue"] = g - r
    out["interaction"] = out["whole_revalue"] - sum(
        out[k + "_revalue"] for k in ["first", "middle", "final"]
    )
    return out


def design(r):
    x = r["change"]
    z = r["initial"] / 100 - 1
    return [1, x, abs(x), z, r["premium_1"], x * z]


def fit(rows):
    if len(rows) < 30:
        return None
    a = np.array([design(r) for r in rows])
    y = np.array([r["inner"] for r in rows])
    beta, _, rank, _ = np.linalg.lstsq(a, y, rcond=None)
    return None if rank < 6 else (beta, min(a[:, 1]), max(a[:, 1]))


def decompose(i, k, t, q, em, cp, stock, symbol):
    if t["status"] != "exit":
        return t["status"], {}
    if t["delay"]:
        return "delayed", {}
    dates = DS[i - 1 : i + 6]
    prev, d, last, end = dates[0], dates[1], dates[-2], dates[-1]
    if not all(m.good(q, em, k, h) and em[k][h][1] > 0 for h in [prev, d, last]):
        return "bad_close", {}
    o, c, _ = q[k][d]
    l = q[k][last][1]
    s = q[k][end][0]
    assert o == t["buy"] and s == t["sell"] and end == t["end"]
    p = q[k][prev][1]
    z, v, w = [em[k][h][1] for h in (prev, d, last)]
    a = split(o, c, l, s, v, w)
    a.update(
        early=c / p - 1,
        early_parity=v / z - 1,
        early_rerating=c / p - v / z,
        premium_0=p / z - 1,
        premium_1=c / v - 1,
        premium_4=l / w - 1,
        change=w / v - 1,
        inner=l / c - 1,
        scale=c / o,
        initial=v,
        stable=constant(cp[k], dates[1:-1]),
    )
    assert abs(sum(a[n] for n in FIELDS) - t["gross"]) < 1e-10
    if end >= CUT:
        r = "cutoff"
    elif not constant(cp[k], dates):
        r = "terms"
    elif not all((symbol, h) in stock for h in [prev, d, last, end]):
        r = "missing"
    elif not all(
        m.good(q, em, k, h)
        and abs(stock[symbol, h][1] * 100 / cp[k][h] / em[k][h][1] - 1) <= 0.005
        for h in [prev, d, last, end]
    ):
        r = "mismatch"
    else:
        u = [
            stock[symbol, prev][1],
            *stock[symbol, d],
            stock[symbol, last][1],
            stock[symbol, end][0],
        ]
        a.update(opening([p, o, c, l, s], u))
        r = "ok"
    a["open_status"] = r
    return "ok", a


def main():
    info, q, em, _ = market()
    cp = prices()
    records = [r for r in read(SRC / "orders.json.gz") if r["rule"] == "R5"]
    book = read(SRC / "accounts.json.gz")["R5"]["primary"]
    orders = {x["id"]: x for x in book["orders"]}
    old = (
        pd.read_csv(SRC / "events.csv", dtype={"id": str, "code": str})
        .query('rule=="R5"')
        .set_index("id")
    )
    assert (
        len(records) == len(old) == len({r["id"] for r in records}) == 843
        and len(orders) == 779
    )
    exclude = defaultdict(set)
    syms = set()
    for rec in records:
        k = rec["code"]
        d = rec["primary"][k]["entry"]
        exclude[d].add(k)
        if DS[IX[d] + 5] < CUT:
            syms.update(info[u]["stock"] for u in [k, *rec["B"]])
    stock = stocks(syms)
    print("inputs", len(stock), len(syms), len(exclude), flush=True)
    fits = []

    @lru_cache(None)
    def pool(i):
        d, last = DS[i], DS[i + 4]
        rows = []
        for k in info:
            if (
                k in exclude[d]
                or not eligible(k, i, info, q, em)
                or not constant(cp[k], DS[i : i + 5])
            ):
                continue
            if not all(m.good(q, em, k, h) and em[k][h][1] > 0 for h in [d, last]):
                continue
            v, w = em[k][d][1], em[k][last][1]
            c, l = q[k][d][1], q[k][last][1]
            rows.append(
                {
                    "change": w / v - 1,
                    "initial": v,
                    "premium_1": c / v - 1,
                    "inner": l / c - 1,
                }
            )
        model = fit(rows)
        fits.append(
            {
                "entry": d,
                "n": len(rows),
                "valid": model is not None,
                **(
                    {
                        **{"b" + str(j): x for j, x in enumerate(model[0])},
                        "low": model[1],
                        "high": model[2],
                    }
                    if model
                    else {}
                ),
            }
        )
        return model

    legs = []
    cash = []
    for r in records:
        k = r["code"]
        uid = r["id"]
        entry = r["primary"][k]["entry"]
        i = IX[entry]
        row = old.loc[uid]
        assert (row.entry, row.code) == (entry, k) and len({k, *r["B"]}) == 6
        model = pool(i)
        group = []
        for u in [k, *r["B"]]:
            t = r["primary"][u]
            assert trade(q[u], i, 5) == t
            reason, a = decompose(i, u, t, q, em, cp, stock, info[u]["stock"])
            if reason == "ok" and model:
                beta, lo, hi = model
                a.update(
                    residual=(a["inner"] - np.dot(design(a), beta)) * a["scale"],
                    inside=lo <= a["change"] <= hi,
                )
            leg = {
                "id": uid,
                "entry": entry,
                "target": k,
                "code": u,
                "role": "T" if u == k else "B",
                "symbol": info[u]["stock"],
                "state": reason,
                "gross": t["gross"],
                "net": t["net"],
                "fee": t["net"] - t["gross"],
                "jump": t["gap"],
                **a,
            }
            legs.append(leg)
            group.append(leg)
            if u == k and uid in orders:
                order = orders[uid]
                assert (
                    order["code"] == u
                    and order["entry"] == entry
                    and order["end"] == t["end"]
                )
                capital = t["buy"] * order["qty"]
                cost = -FEE * order["qty"] * (t["buy"] + t["sell"])
                p = {n: a[n] * capital if reason == "ok" else 0.0 for n in FIELDS}
                p.update(fee=cost, other=0.0 if reason == "ok" else order["pnl"] - cost)
                assert abs(sum(p.values()) - order["pnl"]) < 1e-6
                cash.append({**order, **p, "state": reason})
        for f in ["gross", "net"]:
            assert (
                abs(group[0][f] - row[f]) < 1e-10
                and abs(mean(x[f] for x in group[1:]) - row["B_" + f]) < 1e-10
            )
    assert (
        len(cash) == 779
        and abs(sum(x["pnl"] for x in cash) - book["summary"]["profit"]) < 1e-6
    )
    for name, rows in [("legs", legs), ("cash", cash), ("models", fits)]:
        pd.DataFrame(rows).to_csv(
            HERE / (name + ".csv.gz"),
            index=False,
            compression={"method": "gzip", "mtime": 0},
        )
        print(name, len(rows))


if __name__ == "__main__":
    main()
