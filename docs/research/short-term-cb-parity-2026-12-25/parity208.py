"""L-208: reconcile L-207 trades exactly and attribute only observable segments."""

import sys
from collections import Counter
from pathlib import Path
from statistics import mean

import numpy as np
import pandas as pd

HERE = Path(__file__).resolve().parent
SRC = HERE.parent / "short-term-cb-index-2026-12-25"
sys.path.insert(0, str(SRC))
import events207 as e
from pcf207 import days, m, read, write

PARTS = ["first", "parity", "rerating", "gap"]
DIFF = PARTS + ["fees", "excess", "premium_delta"]
DS = days()
IX = {v: i for i, v in enumerate(DS)}


def prices():
    snap = read(m.SNAP)
    out = {}
    for k, z in snap["cb_daily_cols"].items():
        out[k] = {
            snap["dates"][i]: p
            for i, p in zip(np.cumsum(z["d"]), m.unpack(z["p"]), strict=True)
        }
    return out


def earlier(info, q, em):
    records = {}
    for i, d in enumerate(DS):
        if "2018-02" <= d[:7] <= "2020-03" and DS[i - 1][:7] != d[:7]:
            assert d < "2020-03-06" and i >= 56
            old, matched, audit = e.select(DS, info, q, em, d, i - 5, 1)
            ts = (
                {k: e.trade(DS, q[k], i - 5) for k in sorted(matched) + old}
                if matched
                else {}
            )
            records[d] = {"old": old, "matches": matched, "audit": audit, "trades": ts}
    assert len(records) == 26
    return records


def split(o, c, l, s, v, w):
    parity = c / o * (w / v - 1)
    return {
        "first": (c - o) / o,
        "parity": parity,
        "rerating": (l - c) / o - parity,
        "gap": (s - l) / o,
        "premium_delta": l / w - c / v,
        "change": w / v - 1,
        "premium": c / v - 1,
        "initial": v,
        "inner": l / c - 1,
        "scale": c / o,
    }


def decompose(k, t, d, q, em, cp):
    if t["status"] != "exit":
        return t["status"], None
    i = IX[d]
    if t["end"] != d:
        return "delayed", None
    a, b = DS[i - 5], DS[i - 1]
    assert a == t["entry"] and q[k][d][0] == t["sell"] and q[k][a][0] == t["buy"]
    if not all(m.good(q, em, k, h) for h in (a, b)):
        return "bad_close", None
    c, l = q[k][a][1], q[k][b][1]
    v, w = em[k][a][1], em[k][b][1]
    r = split(t["buy"], c, l, t["sell"], v, w)
    p = [cp[k].get(h) for h in DS[i - 5 : i]]
    r["unchanged"] = all(p) and len(set(p)) == 1
    assert abs(sum(r[f] for f in PARTS) - t["gross"]) < 1e-10
    return "ok", r


def features(r):
    x = r["change"]
    z = r["initial"] / 100 - 1
    return [1, x, abs(x), z, r["premium"], x * z]


def fit(old):
    if len(old) < 15:
        return None
    design = np.array([features(r) for r in old])
    y = np.array([r["inner"] for r in old])
    coef, _, rank, _ = np.linalg.lstsq(design, y, rcond=None)
    if rank != 6:
        return None
    return coef, min(design[:, 1]), max(design[:, 1])


def residual(r, coef):
    return float((r["inner"] - np.dot(coef, features(r))) * r["scale"])


def pnl(t, r, order):
    start = order["qty"] * t["buy"]
    fee = -e.FEE * order["qty"] * (t["buy"] + t["sell"])
    out = {f: (r[f] * start if r else 0.0) for f in PARTS}
    out.update(fees=fee, other=0.0 if r else order["pnl"] - fee)
    assert abs(sum(out.values()) - order["pnl"]) < 1e-6
    return dict(
        code=order["code"],
        month=order["month"],
        qty=order["qty"],
        pnl=order["pnl"],
        complete=r is not None,
        **out,
    )


def analyze(panel, q, em, cp, account):
    rows = []
    cash = []
    legs = []
    models = []
    for d, g in panel.items():
        t = g["trades"]
        computed = {k: decompose(k, tr, d, q, em, cp) for k, tr in t.items()}
        vals = {k: r for k, (_, r) in computed.items() if r is not None}
        for k, (status, part) in computed.items():
            legs.append(
                dict(
                    roll=d, code=k, new=k in g["matches"], status=status, **(part or {})
                )
            )
        old = [vals[k] for k in g["old"] if k in vals]
        model = fit(old)
        reg = {"roll": d, "n_old": len(old), "fitted": model is not None}
        if model is not None:
            coef, low, high = model
            reg.update(low=low, high=high, **{f"b{i}": x for i, x in enumerate(coef)})
        models.append(reg)
        for k, peers in g["matches"].items():
            tr = t[k]
            if k in account:
                assert d[:7] == account[k]["month"]
                cash.append(pnl(tr, vals.get(k), account[k]))
            a = mean(t[c]["gross"] for c in g["old"])
            b = mean(t[c]["gross"] for c in peers)
            missing = next(
                (
                    ("new_" if c == k else "peer_") + computed[c][0]
                    for c in [k, *peers]
                    if c not in vals
                ),
                None,
            )
            row = {
                "month": d[:7],
                "roll": d,
                "code": k,
                "peers": " ".join(peers),
                "status": tr["status"],
                "net": tr["net"],
                "gross": tr["gross"],
                "diff_a": tr["net"] - a,
                "excess": tr["net"] - b,
                "reason": missing or "complete",
                "complete": not missing,
            }
            rows.append(row)
            if missing:
                continue
            target = vals[k]
            controls = [vals[c] for c in peers]
            row["stable"] = target["unchanged"] and all(
                r["unchanged"] for r in controls
            )
            for f in PARTS + ["premium_delta", "change"]:
                row["new_" + f] = target[f]
                row["old_" + f] = mean(r[f] for r in controls)
                row[f] = row["new_" + f] - row["old_" + f]
            row["fees"] = tr["net"] - tr["gross"]
            assert abs(sum(row[f] for f in PARTS) + row["fees"] - row["excess"]) < 1e-9
            if model is not None:
                row.update(
                    in_range=low <= target["change"] <= high,
                    new_resid=residual(target, coef),
                    old_resid=mean(residual(r, coef) for r in controls),
                )
                row["resid"] = row["new_resid"] - row["old_resid"]
    assert len(cash) == len(account)
    return (
        pd.DataFrame(rows),
        pd.DataFrame(cash),
        pd.DataFrame(legs),
        pd.DataFrame(models),
    )


def main():
    info, q, em, overlap = e.data()
    assert overlap == 14496
    pre = earlier(info, q, em)
    post = read(SRC / "orders.json.gz")["M1P"]
    account = {o["code"]: o for o in read(SRC / "accounts.json.gz")["M1P"]["orders"]}
    assert len(account) == 454 and len(post) == 78
    write(HERE / "before.json.gz", pre)
    for panel in (pre, post):
        print(sum((Counter(g["audit"]) for g in panel.values()), Counter()))
    rows, cash, legs, models = analyze(pre | post, q, em, prices(), account)
    for name, frame in zip(
        ["events", "cash", "legs", "models"], [rows, cash, legs, models], strict=True
    ):
        frame.to_csv(HERE / (name + ".csv"), index=False)
    print(rows.groupby([rows.roll < "2020-03-06", "reason"]).size())
    print(cash.sum(numeric_only=True))


if __name__ == "__main__":
    main()
