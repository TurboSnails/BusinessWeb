"""Scalar account checks and exact marginal inclusion under the three randomizations."""

import gzip
import json
from collections import Counter, defaultdict
from math import comb, floor
from statistics import mean

import numpy as np
import twins275 as model
from source275 import BASE, ROOT, read, save


def fee(value, rate):
    return (rate - 0.00025) * value + max(5.0, value * 0.00025)


def fill(r, budget):
    if not r["live"]:
        return 0, 0, 0, 0
    limit = floor(r["ref"] * 1.05 * 100) / 100
    if r["op"] > limit:
        return 0, 0, 0, 0
    shares = int(budget / 1.01 / limit / 100) * 100
    if shares < (200 if r["code"].startswith(("688", "689")) else 100):
        return 0, 0, 0, 0
    spend = r["op"] * shares
    paid = spend * (1 + r["bslip"]) + fee(spend, r["bfee"])
    units = spend / r["adj"]
    value = units * r["exit"]
    rec = value * (1 - r["sslip"]) - fee(value, r["sfee"])
    return shares, paid, rec, value - spend


def replay(data, pick):
    orders = defaultdict(list)
    for r, yes in zip(data["orders"], pick, strict=True):
        if yes:
            orders[r["buy"]].append(r)
    held = {}
    cash = peak = nav = 1e6
    dd = 0
    path = []
    trades = []
    year = {}
    for i, d in enumerate(data["days"]):
        size = min(nav * 0.02, cash / max(1, len(orders[i])))
        for r in orders[i]:
            if r["code"] in held:
                continue
            qty, paid, rec, _ = fill(r, size)
            if qty:
                assert 0 < paid <= size <= cash
                cash -= paid
                held[r["code"]] = (r, qty, paid, rec)
        pos = 0
        for code, (r, q, paid, rec) in list(held.items()):
            if i == r["sell"]:
                cash += rec
                trades.append(
                    [r["signal"], code, data["days"][r["buy"]], d, q, paid, rec]
                )
                del held[code]
            else:
                pos += r["op"] * q / r["adj"] * r["mark"][i - r["buy"]]
        nav = cash + pos
        year[d[:4]] = nav
        peak = max(peak, nav)
        dd = min(dd, nav / peak - 1)
        path.append([d, cash, pos, nav])
    assert not held
    return (
        {
            "end": nav,
            "dd": dd,
            "exposure": mean(p[2] / p[3] for p in path),
            "trades": len(trades),
            **dict(zip(year, np.diff([1e6, *year.values()]), strict=True)),
        },
        trades,
        path,
    )


def verify(data, masks):
    results = read("results.json")
    orig = json.loads(gzip.decompress((BASE / "accounts.json.gz").read_bytes()))
    sampled = read("accounts.json.gz")
    log = read("actual.json.gz")
    test = []
    for i, key in enumerate(["broad", "strict", "top"]):
        actual, trades, path = replay(data, masks["actual"][:, i])
        expect = results["actual"][key]
        for name, v in actual.items():
            assert abs(expect[name] - v) < 1e-6
        vector = [
            [d, *[arr[i] for arr in parts]] for d, *parts in log if isinstance(d, str)
        ]
        assert len(vector) == len(path)
        np.testing.assert_allclose(
            [p[1:] for p in vector], [p[1:] for p in path], atol=1e-6, rtol=0
        )
        if i < 2:
            source = orig[["main", "old_dated"][i]]
            for ours, theirs, fields in [
                (trades, source["trades"], 5),
                (path, source["path"], 1),
            ]:
                assert [a[:fields] for a in ours] == [a[:fields] for a in theirs]
                np.testing.assert_allclose(
                    [p[fields:] for p in ours],
                    [p[fields:] for p in theirs],
                    atol=1e-6,
                    rtol=0,
                )
        test.append([key, len(trades), len(path)])
    for key, account in sampled.items():
        for i in [0, 1, model.B - 2, model.B - 1]:
            actual, trades, path = replay(data, masks[key][:, i])
            for name, v in actual.items():
                assert abs(account[name][i] - v) < 1e-6
            test.append([key, i + 1, len(trades), actual["end"]])
        assert all(
            abs(
                sum(account[str(y)][i] for y in range(2010, 2024))
                - (account["end"][i] - 1e6)
            )
            < 1e-6
            for i in range(model.B)
        )
        freq = (
            1
            + sum(
                v >= results["actual"]["strict"]["end"] - 1e-7 for v in account["end"]
            )
        ) / (model.B + 1)
        assert abs(freq - results[key]["tail"]) < 1e-12
    return test


def probs(n, k, seats=5):
    # Selected item at rank i uses one label. a other labels precede it, k-a-1 follow.
    assert 0 <= k <= n
    if not k or seats <= 0:
        return [0.0] * n
    return [
        sum(comb(i, a) * comb(n - i - 1, k - 1 - a) for a in range(min(k, seats)))
        / comb(n, k)
        for i in range(n)
    ]


def conditional(n, k, upper, counts):
    h = (n + 1) // 2
    return {
        "S": probs(n, k),
        "L": probs(h, upper) + probs(n - h, k - upper, 5 - upper),
        "D": sum(np.array(probs(n, c)) * f for c, f in counts.items())
        / sum(counts.values()),
    }


def exact(data, masks, calendar):
    orders = data["orders"]
    strata = defaultdict(Counter)
    for r in calendar:
        strata[r["signal"][:4], r["n"]][r["k"]] += 1
    prob = {key: np.zeros(len(orders)) for key in "SLD"}
    upper = np.zeros(len(orders), bool)
    by_day = model.slices(orders)
    for r in calendar:
        ix = by_day[r["buy"]]
        n, k = r["n"], r["k"]
        assert n == len(ix)
        upper[ix[: (n + 1) // 2]] = True
        counts = strata[r["signal"][:4], n]
        values = conditional(n, k, r["upper"], counts)
        for name, p in values.items():
            prob[name][ix] = p
            expected = (
                min(k, 5)
                if name != "D"
                else sum(min(5, c) * f for c, f in counts.items())
                / sum(counts.values())
            )
            assert abs(sum(p) - expected) < 1e-8
    strict = masks["actual"][:, 1]
    template = {}
    fixed = np.array([fill(r, 20000) for r in orders])
    paid = fixed[:, 1]
    pnl = fixed[:, 2] - paid
    gross = fixed[:, 3]
    for key, p in prob.items():
        actual = masks[key]
        assert abs(sum(p) - sum(strict)) < 1e-7
        assert actual[p == 1].all() and not actual[p == 0].any()
        overlap = actual[strict].sum(0)
        assert (
            abs(overlap.mean() - p[strict].sum())
            < 6 * overlap.std() / np.sqrt(model.B) + 1e-6
        )
        template[key] = {
            "forced": int((p == 1).sum()),
            "forcedStrict": int((p[strict] == 1).sum()),
            "mutableDays": sum(
                bool(np.any((p[ix] > 0) & (p[ix] < 1))) for ix in by_day.values()
            ),
            "overlap": float(p[strict].sum()),
            "simOverlap": float(overlap.mean()),
            "maxFreqError": float(np.max(np.abs(actual.mean(1) - p))),
        }
    prob.update(strict=strict.astype(float), top=masks["actual"][:, 2].astype(float))
    fixed_totals = {}
    for key, p in prob.items():
        fixed_totals[key] = {
            name: float(p @ vals)
            for name, vals in {
                "gross": gross,
                "net": pnl,
                "paid": paid,
                "cost": gross - pnl,
                "upperNet": pnl * upper,
                "lowerNet": pnl * ~upper,
                "upperOrders": upper,
                "fills": paid > 0,
            }.items()
        }
    detail = []
    for ix in by_day.values():
        totals = {name: float(p[ix] @ pnl[ix]) for name, p in prob.items()}
        detail.append(
            dict(
                date=orders[ix[0]]["signal"],
                n=len(ix),
                k=sum(orders[i]["strict"] for i in ix),
                **totals,
            )
        )
    diff = np.array([r["L"] - r["S"] for r in detail])
    save("fixed.json.gz", detail)
    return {
        "assignment": template,
        "fixed": fixed_totals,
        "contribution": {
            "net": diff.sum(),
            "top10": np.sort(diff)[-10:].sum(),
            "trim": np.sort(diff)[:-10].sum(),
            "positive": int(sum(diff > 1e-7)),
            "negative": int(sum(diff < -1e-7)),
        },
    }


def main():
    data = read("panel.json.gz")
    masks, calendar = model.schedule(data["orders"])
    assert [
        {k: v for k, v in r.items() if k != "timing"} for r in read("days.json.gz")
    ] == calendar
    test = verify(data, masks)
    result = exact(data, masks, calendar)
    print(json.dumps(result, indent=1))
    result["replay"] = test
    (ROOT / "audit.json").write_text(
        json.dumps(result, indent=1, allow_nan=False) + "\n"
    )


if __name__ == "__main__":
    main()
