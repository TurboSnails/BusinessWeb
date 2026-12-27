"""Explain the gap between a day-weighted study and the cash-constrained simulations."""

import json
import math

import numpy as np
import pandas as pd
from study332 import HERE, TESTS, base, lib


def attribute(m, e, orders, curve, summary, op, ref):
    assert e[base.REFS].notna().all().all()
    daily = e.groupby("day").net.mean()
    g = (
        e[~e.title.str.contains("说明会|交流会")]
        .groupby("day")[["net", "industry"]]
        .mean()
    )
    out = {
        "withoutMeetings": {
            "days": len(g),
            "net": g.net.mean(),
            "industry": g.industry.mean(),
        },
        "daily": daily.mean(),
        "all": e.net.mean(),
    }
    e = e.copy()
    idx = e.t.to_numpy(), e.j.to_numpy()
    e["adv"] = m.adv[idx]
    e = e.sort_values(["day", "adv", "code"], ascending=[True, False, True])
    e["rank"] = e.groupby("day").cumcount() + 1
    history = curve.set_index("date")
    positions = {}
    reasons = {}
    lookup = orders.set_index(["buy", "code"], verify_integrity=True)
    for buy, block in e.groupby("buy"):
        prev = str(m.days[block.t.iloc[0]].date())
        marks = history.loc[prev]
        budget = min(
            0.02 * marks.nav, (1 - marks.exposure) * marks.nav / min(5, len(block))
        )
        for r in block.itertuples():
            i, j = r.t + 1, r.j
            key = buy, r.code
            cap = (
                math.floor(ref[i, j] * 1.05 * 100) / 100
                if np.isfinite(ref[i, j])
                else 0
            )
            if r.rank > 5:
                reason = "crowded"
            elif positions.get(r.code, "") >= buy or r.status == 1:
                reason = "unfilled"
            elif op[i, j] > cap:
                reason = "above_limit"
            elif budget / 1.01 < cap * (
                200 if r.code.startswith(("688", "689")) else 100
            ):
                reason = "too_small"
            else:
                reason = "buys"
                positions[r.code] = lookup.loc[key, "sell"]
                assert cap == lookup.loc[key, "budgeted_limit"]
            assert (reason == "buys") == (key in lookup.index)
            reasons[r.Index] = reason
    e["reason"] = pd.Series(reasons)
    e = e.merge(
        orders[["code", "buy", "sell", "paid", "pnl"]],
        on=["code", "buy"],
        how="left",
        validate="one_to_one",
    )
    out["skips"] = {}
    live = e
    for reason in ["crowded", "unfilled", "above_limit", "too_small"]:
        rejected = live[live.reason == reason]
        live = live[live.reason != reason]
        out["skips"][reason] = {
            "n": len(rejected),
            "removedNet": float(rejected.net.mean()) if len(rejected) else None,
            "remainingNet": float(live.net.mean()),
        }
        if reason != "crowded":
            assert len(rejected) == summary["counts"].get(reason, 0)
    assert len(live) == len(orders)
    paid = live.paid.sum()
    out["estimate"] = np.average(live.net, weights=live.paid)
    out["paid"] = paid
    out["realized"] = live.pnl.sum() / paid
    out["end"] = live.pnl.sum()
    out["stuck"] = [
        {
            "code": a.code,
            "buy": a.buy,
            "sell": a.sell,
            "event": a.net,
            "pnl": a.pnl,
            "realized": a.pnl / a.paid,
        }
        for a in live[live.status == 2].itertuples()
    ]
    assert abs(out["end"] - summary["net_profit"]) < 1e-6
    return out, e[["code", "id", "buy", "sell", "rank", "net", "reason", "paid", "pnl"]]


def run():
    m = lib.Market()
    assert m.days[-1] < pd.Timestamp("2023-11-01")

    def read(name):
        return pd.read_csv(HERE / (name + ".csv.gz"), dtype={"code": str})

    e = read("events")
    o = read("orders")
    c = read("curves")
    tests = json.loads((HERE / "results.json").read_text())["tests"]
    op = lib.l182.matrix(m, "open")
    ref = lib.l182.matrix(m, "ref_close")
    d = {}
    parts = []
    for k in TESTS:
        d[k], a = attribute(
            m, e[e[k]], o[o.rule == k], c[c.rule == k], tests[k]["account"], op, ref
        )
        parts.append(a.assign(rule=k))
    (HERE / "bridge.json").write_text(json.dumps(d, indent=2, allow_nan=False) + "\n")
    pd.concat(parts).to_csv(
        HERE / "fills.csv.gz", index=False, compression={"method": "gzip", "mtime": 0}
    )


if __name__ == "__main__":
    run()
