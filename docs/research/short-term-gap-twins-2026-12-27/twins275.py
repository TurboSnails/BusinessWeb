"""Conditional randomization of L-192 earnings labels with fully funded accounts."""

import json
from collections import defaultdict

import numpy as np
from source275 import ROOT, read, save

B = 4999
CAP = 1_000_000


def slices(orders):
    idx = defaultdict(list)
    for i, r in enumerate(orders):
        idx[r["buy"]].append(i)
    return {d: np.asarray(v) for d, v in idx.items()}


def sample(priority, count):
    # Random ranks within each column. Limit the labelled names in the original liquidity order.
    ranked = priority.argsort(axis=0, kind="stable").argsort(axis=0, kind="stable")
    return ranked < count


def schedule(orders):
    groups = slices(orders)
    strata = defaultdict(list)
    k = {}
    tag = np.array([o["strict"] for o in orders])
    rng = np.random.default_rng(275)
    shifted = {}
    for d, ix in groups.items():
        strata[orders[ix[0]]["signal"][:4], len(ix)].append(d)
        k[d] = int(tag[ix].sum())
    for ds in strata.values():
        shuffled = rng.permuted(
            np.tile(np.array([k[d] for d in ds])[:, None], (1, B)), axis=0
        )
        for d, a in zip(ds, shuffled, strict=True):
            shifted[d] = a
    mask = {
        n: np.zeros((len(orders), m), bool)
        for n, m in [("actual", 3), ("S", B), ("L", B), ("D", B)]
    }
    calendar = []
    for d, ix in groups.items():
        n = len(ix)
        flags = tag[ix]
        slots = min(5, k[d])
        mask["actual"][ix, 0] = np.arange(n) < 5
        mask["actual"][ix, 1] = flags & (flags.cumsum() <= 5)
        mask["actual"][ix, 2] = np.arange(n) < slots
        rank = rng.random((n, B))
        a = sample(rank, k[d])
        b = sample(rank, shifted[d])
        j = (n + 1) // 2
        c = np.vstack(
            [
                sample(p, f.sum())
                for f, p in [(flags[:j], rank[:j]), (flags[j:], rank[j:])]
            ]
        )
        record = {
            "signal": orders[ix[0]]["signal"],
            "buy": d,
            "n": n,
            "k": k[d],
            "slots": slots,
            "upper": int(flags[:j].sum()),
        }
        for name, z, count in [("S", a, k[d]), ("L", c, k[d]), ("D", b, shifted[d])]:
            assert np.all(z.sum(0) == count)
            if name == "L":
                assert np.all(z[:j].sum(0) == record["upper"])
            pick = z & (z.cumsum(0) <= 5)
            mask[name][ix] = pick
            assert np.all(pick.sum(0) == np.minimum(5, count))
            record[name + "forced"] = int(pick.all(1).sum())
            record[name + "changed"] = float((pick.sum(0) != slots).mean())
        calendar.append(record)
    for ds in strata.values():
        idx = np.concatenate([groups[d] for d in ds])
        assert np.all(mask["D"][idx].sum(0) == mask["actual"][idx, 1].sum())
    return mask, calendar


def replay(data, pick):
    n = pick.shape[1]
    orders = data["orders"]
    stages = slices(orders)
    book = {}
    cash = np.full(n, CAP, dtype=float)
    peak = nav = cash.copy()
    draw = np.zeros(n)
    exposure = np.zeros(n)
    trades = np.zeros(n, int)
    realized = np.zeros(n)
    cost_basis = np.zeros(n)
    byyear = {}
    last = nav.copy()
    byday = []
    dates = data["days"]
    for d, day in enumerate(dates):
        if d in stages:
            ix = stages[d]
            budget = np.minimum(nav * 0.02, cash / np.maximum(1, pick[ix].sum(0)))
            for i in ix:
                r = orders[i]
                if not r["live"] or not pick[i].any():
                    continue
                allowed = pick[i].copy()
                for key, (units, _, _) in book.items():
                    if orders[key]["code"] == r["code"]:
                        allowed &= units == 0
                limit = np.floor(r["ref"] * 1.05 * 100) / 100
                if r["op"] > limit:
                    continue
                qty = (budget / 1.01 / limit / 100).astype(int) * 100
                if r["code"].startswith(("688", "689")):
                    qty[qty < 200] = 0
                qty[~allowed] = 0
                value = qty * r["op"]
                paid = (
                    value * (1 + r["bslip"])
                    + value * (r["bfee"] - 0.00025)
                    + np.where(qty > 0, np.maximum(5.0, value * 0.00025), 0)
                )
                assert np.all(paid <= budget) and np.all(cash >= paid)
                cash -= paid
                cost_basis += paid
                trades += qty > 0
                if n == 3:
                    byday.append([int(i), qty.tolist(), paid.tolist()])
                book[i] = (value / r["adj"], paid, qty)
        mark = np.zeros(n)
        for i, (units, paid, qty) in list(book.items()):
            r = orders[i]
            if r["sell"] > d:
                mark += units * r["mark"][d - r["buy"]]
                continue
            value = units * r["exit"]
            proceeds = value * (1 - r["sslip"]) - (
                value * (r["sfee"] - 0.00025)
                + np.where(qty > 0, np.maximum(5.0, value * 0.00025), 0)
            )
            cash += proceeds
            cost_basis -= paid
            realized += proceeds - paid
            if n == 3:
                byday.append([int(i), None, proceeds.tolist()])
            del book[i]
        nav = cash + mark
        assert np.all(nav > 0) and np.all(cash >= 0)
        assert np.max(np.abs(CAP + realized - cost_basis - cash)) < 1e-5
        exposure += mark / nav
        peak = np.maximum(nav, peak)
        draw = np.minimum(draw, nav / peak - 1)
        if n == 3:
            byday.append([day, cash.tolist(), mark.tolist(), nav.tolist()])
        if d == len(dates) - 1 or dates[d + 1][:4] != day[:4]:
            byyear[day[:4]] = nav - last
            last = nav.copy()
    assert not book
    assert np.allclose(sum(byyear.values()), cash - CAP, atol=1e-6, rtol=0)
    return dict(
        end=cash, exposure=exposure / len(dates), dd=draw, trades=trades, **byyear
    ), byday


def stats(a):
    q = np.quantile(a, [0.025, 0.5, 0.975])
    return {
        "avg": float(np.mean(a)),
        "lo": float(q[0]),
        "mid": float(q[1]),
        "hi": float(q[2]),
    }


def main():
    data = read("panel.json.gz")
    mask, calendar = schedule(data["orders"])
    out = {}
    for k, pick in mask.items():
        out[k], history = replay(data, pick)
        if k == "actual":
            save("actual.json.gz", history)
        print(k, stats(out[k]["end"]), flush=True)
    for name, a, b in [
        ("stock", "actual", "S"),
        ("timing", "S", "D"),
        ("total", "actual", "D"),
        ("liquid", "actual", "L"),
    ]:
        out[name] = {
            k: (x[1] if a == "actual" else x) - out[b][k] for k, x in out[a].items()
        }
    for k in out["stock"]:
        np.testing.assert_allclose(
            out["stock"][k] + out["timing"][k], out["total"][k], atol=1e-7
        )
    result = {
        "rounds": B,
        "actual": {
            key: {k: float(v[i]) for k, v in out["actual"].items()}
            for i, key in enumerate(["broad", "strict", "top"])
        },
    }
    for name, group in out.items():
        if name == "actual":
            continue
        result[name] = {k: stats(x) for k, x in group.items()}
        if name in mask:
            result[name]["tail"] = (
                1 + int((group["end"] >= out["actual"]["end"][1] - 1e-7).sum())
            ) / (B + 1)
        else:
            print(name, result[name]["end"])
    movable = defaultdict(list)
    for row in calendar:
        movable[row["signal"][:4], row["n"]].append(row)
    for rows in movable.values():
        for row in rows:
            row["timing"] = len({r["slots"] for r in rows}) > 1
    result["counts"] = {
        "days": len(calendar),
        "labels": sum(r["k"] for r in calendar),
        "orders": sum(r["slots"] for r in calendar),
        "mixedDays": sum(0 < r["k"] < r["n"] for r in calendar),
        "mixedOrders": sum(r["slots"] for r in calendar if r["k"] < r["n"]),
        "timingDays": sum(r["timing"] for r in calendar),
        "timingSlots": sum(r["slots"] for r in calendar if r["timing"]),
        "topOverlap": int((mask["actual"][:, 1] & mask["actual"][:, 2]).sum()),
        "meanDatesChanged": sum(r["Dchanged"] for r in calendar),
    }
    print(result["counts"])
    save("days.json.gz", calendar)
    save(
        "accounts.json.gz",
        {n: {k: v.tolist() for k, v in out[n].items()} for n in ["S", "L", "D"]},
    )
    (ROOT / "results.json").write_text(
        json.dumps(result, indent=1, allow_nan=False) + "\n"
    )


if __name__ == "__main__":
    main()
