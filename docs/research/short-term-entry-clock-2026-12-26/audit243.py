"""Common-fill and interval attribution, including uncertainty of price-limit crossings."""

import json

import numpy as np
import pandas as pd

from run243 import save
from tape243 import BOOKS, HERE, fee, lib, lots


def value(m, r, n, p):
    if n == 0:
        return 0.0
    j, i = r.j, r.t + 1
    due = i + 10
    amt = p * n
    paid = amt * (1 + m.slip[i, j]) + fee(amt, m.rb[i])
    sale = n * r.op * r.sale_ratio
    s = m.next_sell[due, j]
    if s <= due + 20:
        sale = sale * (1 - m.slip[s, j]) - fee(sale, m.rs[s])
    return (sale - paid) / 20000


def calc(m, r):
    o = value(m, r, r.O_qty, r.op)
    delta = value(m, r, min(r.O_qty, r.N_qty), r.x_vwap) - value(
        m, r, min(r.O_qty, r.N_qty), r.op
    )
    assert abs(o - r.O_main) < 1e-12
    if not (r.live and r.N and r.x_ok and r.x_low <= r.cap):
        assert not r.N_qty
        return 0.0, 0.0, 0.0, delta
    q = min(lots(20000, r.cap, r.code), int(r.x_room))
    if r.code.startswith(("688", "689")) and q < 200:
        q = 0
    adverse = value(m, r, q, min(r.cap, r.x_high))
    good = value(m, r, q, r.x_low)
    if r.x_high > r.cap:
        assert not r.N_qty
        adverse = min(0.0, adverse)
        good = max(0.0, good)
    else:
        assert q == r.N_qty
        assert abs(value(m, r, q, min(r.x_vwap, r.cap)) - r.N_main) < 1e-12
    assert abs(adverse - r.N_worst) < 1e-12
    return adverse, good, int(r.x_high > r.cap and q > 0), delta


def audit(m, x):
    g = x.reset_index(drop=True).copy()
    g[["lower", "upper", "cross", "same"]] = pd.DataFrame(
        [calc(m, r) for r in g.itertuples()]
    )

    def avg(v):
        return v.groupby(g.day).mean().mean()

    z = {"cross": int(g.cross.sum())}
    both = (g.O_qty > 0) & (g.N_qty > 0)
    common = (g.N_main - g.O_main).where(both, 0.0)
    z.update(
        shared=both.sum(),
        open_only=((g.O_qty > 0) & ~both).sum(),
        later_only=((g.N_qty > 0) & ~both).sum(),
        common_gain=avg(common),
        same_qty=avg(g.same),
        qty_effect=avg(common - g.same),
        open_removed=-avg(g.O_main.where(~both, 0)),
        extra_gain=avg(g.N_main.where(~both, 0)),
    )
    assert (
        abs(
            z["common_gain"]
            + z["open_removed"]
            + z["extra_gain"]
            - avg(g.N_main - g.O_main)
        )
        < 1e-12
    )
    for k in "NSR":
        if k == "N":
            a, b = g.lower - g.O_main, g.upper - g.O_main
        else:
            a, b = -g.upper.where(~g[k], 0), -g.lower.where(~g[k], 0)
        z[k] = {"lower": avg(a), "upper": avg(b)}
    return z


def verify_opening(m, z, k, record):
    # Separate accounting by reusing L-192 with its original zero-position prehistory.
    from book242 import account

    q = {(r.t + 1, r.j): (r.op, r.ref) for r in z.itertuples()}
    stats, t = account(m, z, q)
    assert abs(stats["end"] - record["nav"]) < 1e-6
    raw = pd.read_csv(
        HERE / "fills.csv.gz", dtype={"code": str}, float_precision="round_trip"
    )
    a = raw[raw.rule == k + "O"]
    assert len(t["trades"]) == len(a)
    for r, b in zip(t["trades"], a.itertuples(), strict=True):
        assert r[1:5] == [b.code, b.buy, b.sell, b.qty] and np.allclose(
            r[-2:], [b.paid, b.received], rtol=0, atol=1e-7
        )
    return len(a)


def main():
    assert lib.CUT <= pd.Timestamp("2023-11-01")
    m = lib.Market()
    a = pd.read_csv(
        HERE / "events.csv.gz", dtype={"code": str}, float_precision="round_trip"
    )
    r = json.loads((HERE / "results.json").read_text())
    out = {}
    for k in BOOKS:
        z = a[a.book == k]
        out[k] = audit(m, z)
        out[k]["open_check"] = verify_opening(m, z, k, r["accounts"][k + "O"])
    save("audit.json", out)


if __name__ == "__main__":
    main()
