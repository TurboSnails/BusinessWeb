"""Attribute order filtering, concentration and same-day volume differences."""

import json
import math

import numpy as np
import pandas as pd
from study336 import HERE, TESTS, base, lib


def attribute(m, e, orders, curve, summary, op, ref):
    out = {
        "daily": e.dropna(subset=base.REFS).groupby("day").net.mean().mean(),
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


def overlap(e):
    z = e.groupby(["day", "V"]).net.mean().unstack("V").dropna()
    return [
        {
            "day": d,
            "hit": row[True],
            "other": row[False],
            "diff": row[True] - row[False],
        }
        for d, row in z.iterrows()
    ]


def run():
    m = lib.Market()
    assert m.days[-1] < pd.Timestamp("2023-11-01")

    def read(name):
        return pd.read_csv(HERE / (name + ".csv.gz"), dtype={"code": str})

    e, o, c = map(read, ["events", "orders", "curves"])
    tests = json.loads((HERE / "results.json").read_text())["tests"]
    op, ref = [lib.l182.matrix(m, k) for k in ["open", "ref_close"]]
    parts = []
    out = {}
    for k in TESTS:
        x = e[e[k]]
        book = o[o.rule == k]
        z, fills = attribute(m, x, book, c[c.rule == k], tests[k]["account"], op, ref)
        y = x.dropna(subset=base.REFS)
        z["common"] = overlap(y) if len(k) == 1 else []
        z["windows"] = {}
        for label, first, last in [
            ("early", "2015", "2018-11-23"),
            ("middle", "2018-11-23", "2021"),
            ("late", "2021", "2024"),
        ]:
            v = y[(y.day >= first) & (y.day < last)]
            d = v.groupby("day").mean(numeric_only=True)
            q = book.merge(
                x[["day", "code", "buy"]], on=["code", "buy"], validate="one_to_one"
            )
            q = q[(q.day >= first) & (q.day < last)]
            z["windows"][label] = {
                "n": len(v),
                "days": len(d),
                "buys": len(q),
                "pnl": q.pnl.sum(),
                **{col: base.avg(d[col]) for col in ["net", *base.REFS]},
            }
        out[k] = z
        parts.append(fills.assign(rule=k))
    (HERE / "bridge.json").write_text(json.dumps(out, indent=2, allow_nan=False) + "\n")
    pd.concat(parts).to_csv(
        HERE / "fills.csv.gz", index=False, compression={"method": "gzip", "mtime": 0}
    )


if __name__ == "__main__":
    run()
