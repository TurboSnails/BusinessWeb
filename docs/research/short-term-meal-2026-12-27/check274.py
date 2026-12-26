"""Verify returns from the comparison feed, then bound classification error."""

import gzip
import itertools
import json
from collections import Counter
from datetime import date
from decimal import Decimal
from pathlib import Path
from statistics import mean

import numpy as np

ROOT = Path(__file__).resolve().parent


def load(name):
    return json.loads(gzip.decompress((ROOT / name).read_bytes()))


def possibilities(q):
    o, h, l, c = q
    if not l <= min(c, o) <= max(c, o) <= h:
        return ["+", "-", "0"]
    return ["+" if c > o else "-" if c < o else "0"]


def keys(w, m, b):
    return {
        ("W" + i if w else i + j) if i != "0" and (w or j != "0") else ""
        for i in m
        for j in b
    }


def bounds(fixed, uncertain):
    def extreme(reverse):
        total = sum(fixed)
        n = len(fixed)
        means = [total / n] if n else []
        for v in sorted(uncertain, reverse=reverse):
            n += 1
            total += v
            means.append(total / n)
        return (max if reverse else min)(means)

    return [extreme(False), extreme(True)]


def check_ci(choices, control, values, target, starts):
    n = len(choices)
    sel = values[:, 0][choices]
    alt = values[:, 1][control]
    impact = np.zeros_like(values)
    impact[choices, 0] = (sel - sel.mean()) / len(sel)
    impact[control, 1] = -(alt - alt.mean()) / len(alt)
    impact[:, 1] += impact[:, 0]
    extended = np.vstack((impact, impact[:11]))
    partial = np.concatenate((np.zeros((1, 2)), extended.cumsum(axis=0)))
    z = (partial[starts + 11] - partial[starts]).sum(axis=1)
    remainder = n % 11 or 11
    z -= partial[starts[:, -1] + 11] - partial[starts[:, -1] + remainder]
    for i, (k, val) in enumerate(
        [("net", sel.mean()), ("delta", sel.mean() - alt.mean())]
    ):
        expected = target["stats"][k]
        np.testing.assert_allclose(
            np.percentile(z[:, i] + val, [2.5, 97.5]), expected["ci"], atol=1e-6, rtol=0
        )
        hac = np.linalg.norm(np.convolve(impact[:, i], np.ones(11))) / np.sqrt(11)
        assert abs(val / hac - expected["t"]) < 1e-7
        assert abs((1 + (z[:, i] >= val - 1e-9).sum()) / 20000 - expected["p"]) < 1e-6


def cashlog(entries):
    cash = peak = Decimal(1000000)
    draw = volume = 0
    log = []
    for r in entries:
        price = Decimal(r["o"]) / 1000
        estimate = Decimal(r["prev"]) * Decimal("0.110055")
        n = int(cash // estimate) * 100 if r["fill"] == "ok" else 0
        if n:
            assert price * n * Decimal("1.0005") <= cash
            cash += n * (
                Decimal(r["c"]) / 1000 * Decimal(".9995") - price * Decimal("1.0005")
            )
            volume = max(volume, n / r["v"])
        peak = max(peak, cash)
        draw = min(draw, float(cash / peak - 1))
        log.append([r["d"], n, float(cash)])
    return {"cash": float(cash), "dd": draw, "volume": volume, "log": log}


def main():
    import meal274 as core

    x = load("quotes.json.gz")
    old = load("trades.json.gz")
    stats = json.loads((ROOT / "results.json").read_text())["rules"]
    counts = Counter()
    fixed = []
    flags = {}
    with (ROOT / "wasde.csv").open() as file:
        event = {
            f"{a[0]}-{m:02}-{int(d):02}"
            for line in file.read().splitlines()[1:]
            if (a := line.split(","))
            for m, d in enumerate(a[1:], 1)
            if d
        }
    assert len(event) == 82
    assert len(old["rows"]) == len(x["days"]) - 1
    for code in ["S", "SM"]:
        session = sorted((t, q) for t, q in x[code].items() if "2019-12-31" <= t)
        assert all(date.fromisoformat(d).weekday() < 5 for d, _ in session)
        assert not any(y[1] == z[1] for y, z in itertools.pairwise(session))
        counts[code + "Bad"] = sum(len(possibilities(q)) == 3 for t, q in session)
    assert x["S"].keys() == x["SM"].keys()
    for p, d, r in zip(x["days"][:-1], x["days"][1:], old["rows"], strict=True):
        assert (r["d"], r["p"]) == (d, p)
        us = sorted(t for t in x["S"] if p <= t < d)
        assert us == r["us"]
        key = ""
        if len(us) == 1:
            t = us[0]
            a, b = x["SM"][t], x["S"][t]
            i, j = ["+" if q[3] > q[0] else "-" if q[3] < q[0] else "0" for q in [a, b]]
            key = keys(t in event, [i], [j]).pop()
            flags[d] = keys(t in event, possibilities(a), possibilities(b))
            assert r["report"] == (t in event)
            if len(flags[d]) > 1:
                counts["ambiguous"] += 1
        else:
            flags[d] = {""}
        assert r["key"] == key
        o, h, l, c = x["tx"][d]
        assert [o, c, x["tx"][p][3]] == [r["o"], r["c"], r["prev"]]
        assert l <= min(o, c) <= max(o, c) <= h
        v = r["v"]
        tx = x["txVolume"][d]
        if v and abs(tx / v - 1) > 0.01:
            counts["dailyQtyDiff"] += 1
        if d >= "2022-09-01":
            hours = [
                x["hour"][d + " " + z + ":00"]
                for z in ["10:30", "11:30", "14:00", "15:00"]
            ]
            oc = hours[0][0] != o or hours[-1][3] != c
            hl = max(q[1] for q in hours) != h or min(q[2] for q in hours) != l
            counts["hourOC"] += oc
            counts["hourHL"] += hl
            counts["hourAny"] += oc or hl
            hv = sum(q[4] for q in hours)
            counts["hourVolumeDiff"] += bool(v and abs(hv / v - 1) > 0.01)
            if not v:
                assert hv > 0 and abs(tx / hv - 1) <= 0.01
                fixed.append([d, key, hv, tx])
                x["daily"][d][4] = hv
    print(counts, fixed)
    new = core.panel(x, event)
    summary = {}
    starts = np.random.default_rng(274).integers(
        len(new), size=(19999, (len(new) + 10) // 11)
    )
    for idx, rows in enumerate([old["rows"], new]):
        # Decimal calculation is deliberately distinct from the two price ratios used by the simulator.
        arr = []
        for r in rows:
            o, h, l, c = x["tx"][r["d"]]
            if r["v"] == 0 or o >= r["prev"] * 1.095:
                arr.append([0.0, 0.0])
            else:
                assert c > r["prev"] * 0.905
                arr.append(
                    [
                        float(Decimal(c * 9995) / Decimal(o * 10005) * 10000 - 10000),
                        (c - o) / o * 10000,
                    ]
                )
        values = np.array(arr)
        for k in stats:
            z = core.analyze(rows, k) if idx else stats[k]
            choices = np.array([r["key"] == k for r in rows])
            if k[0] == "W":
                controls = np.array(
                    [
                        len(r["us"]) == 1
                        and r["us"][0] not in event
                        and (x["SM"][r["us"][0]][3] - x["SM"][r["us"][0]][0])
                        * (1 if k[1] == "+" else -1)
                        > 0
                        for r in rows
                    ]
                )
            else:
                controls = np.array(
                    [
                        r["key"] in ("++", "--", "+-", "-+") and r["key"] != k
                        for r in rows
                    ]
                )
            a = z["scenarios"]["base"]
            assert choices.sum() == a["n"] and controls.sum() == a["nc"]
            assert (
                abs(a["net"] - values[choices, 0].mean()) < 1e-7
                and abs(a["control"] - values[controls, 1].mean()) < 1e-7
            )
            check_ci(choices, controls, values, z, starts)
            orders = [r for r in rows if r["key"] == k]
            book = cashlog(orders)
            log = z["book"].pop("log") if idx else old["accounts"][k]
            assert log == book.pop("log")
            for name, val in book.items():
                assert abs(val - z["book"][name]) < 1e-8
            if idx:
                sure = [
                    v[0]
                    for r, v in zip(rows, values, strict=True)
                    if flags[r["d"]] == {k}
                ]
                maybe = [
                    v[0]
                    for r, v in zip(rows, values, strict=True)
                    if k in flags[r["d"]] and len(flags[r["d"]]) > 1
                ]
                price_ratio = mean(r["c"] / r["o"] for r in orders if r["fill"] == "ok")
                z.update(
                    certain=len(sure),
                    uncertain=len(maybe),
                    bounds=bounds(sure, maybe),
                    breakeven=10000 * (price_ratio - 1) / (price_ratio + 1),
                )
                summary[k] = z
    corrected = core.holm({k: z["stats"]["p"] for k, z in summary.items()})
    for k, z in summary.items():
        z["holm"] = corrected[k]
        z["gates"] = core.decide(k, z)
        z["observe"] = all(z["gates"].values())
        print(
            k,
            z["scenarios"]["base"]["net"],
            z["book"]["cash"],
            z["certain"],
            z["uncertain"],
            z["bounds"],
            z["breakeven"],
        )
    (ROOT / "audit.json").write_text(
        json.dumps(
            {"counts": dict(counts), "fixed": fixed, "rules": summary},
            indent=1,
            allow_nan=False,
        )
        + "\n"
    )


if __name__ == "__main__":
    main()
