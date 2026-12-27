"""Cash and P&L in 1e-7 yuan. Prices in mills. A group is one bond-month."""

import sys
from collections import Counter
from pathlib import Path

import numpy as np

HERE = Path(__file__).resolve().parent
U = HERE.parent / "short-term-cb-exit-2026-12-27"
sys.path.insert(0, str(U))
from exit283 import DS, IX, m, market, pools, signals

UNIT = 10000000
NEW = "2022-08-01"


def prepare():
    sig = signals()
    q = market()[1]
    cp = pools()[1]
    groups = []
    for b in m.read(U / "books.json.gz")["P"]:
        start, end = b["day"], b["end"]
        for k, (n, cash) in sorted(b["base"].items()):
            group = []
            for day in DS[IX[start] + 1 : IX[end]]:
                if (day, k) not in sig:
                    continue
                a, c, v = q[k][day]
                ref = m.mill(sig[day, k][1])
                assert m.mill(q[k][DS[IX[day] - 1]][1]) == ref
                mark = max(d for d in q[k] if day <= d <= end)
                coup = sum(round(z * UNIT) for d, z in cp[k].items() if day < d <= end)
                row = {
                    "id": day + "-" + k,
                    "code": k,
                    "day": day,
                    "end": end,
                    "mark": mark,
                    "terminal": m.mill(q[k][mark][1]),
                    "coupon": coup,
                    "n": n,
                    "initial": round(cash * UNIT),
                    "open": m.mill(a),
                    "close": m.mill(c),
                    "vol": v,
                    "lo": (8 * ref + 5) // 10 if day >= NEW else 0,
                    "hi": (12 * ref + 5) // 10 if day >= NEW else 10**9,
                }
                group.append(row)
            if group:
                groups.append(group)
    return groups


def trade(r, cash, sell, buy, fail=False):
    n = r["n"]
    if sell <= r["lo"]:
        return "skip", 0, 0
    income = sell * 9985 * n
    cap = min(r["hi"], (income + cash) // (10015 * n))
    normal = buy <= cap and buy < r["hi"]
    if not normal or fail:
        return (
            "miss" if normal else "blocked",
            income - n * (r["terminal"] * 9985 + r["coupon"]),
            cap,
        )
    pnl = income - n * buy * 10015
    assert cash + pnl >= 0
    return "rebuy", pnl, cap


def path(group, a=0, b=0, skip=(), miss=()):
    cash = group[0]["initial"]
    for r in group:
        s = r["open"] * (10000 - a) // 10000
        c = (r["close"] * (10000 + b) + 9999) // 10000
        flag, pnl, cap = (
            ("skip", 0, 0) if r["id"] in skip else trade(r, cash, s, c, r["id"] in miss)
        )
        yield r, flag, pnl, cap, cash
        if flag in ("blocked", "miss"):
            break
        cash += pnl


def replay(groups, a=0, b=0, skip=(), miss=()):
    return [row for g in groups for row in path(g, a, b, skip, miss)]


def report(rows):
    return {
        "yuan": sum(t[2] for t in rows) / UNIT,
        "sold": sum(t[1] != "skip" for t in rows),
        "blocked": sum(t[1] in ("blocked", "miss") for t in rows),
        "stale": sum(
            t[1] in ("blocked", "miss") and t[0]["mark"] != t[0]["end"] for t in rows
        ),
    }


def base(groups):
    expected = {
        x["day"] + "-" + x["code"]: x
        for y in m.read(U / "events.json.gz")["PA"]
        for x in y["trades"]
    }
    data = []
    for r, flag, pnl, cap, cash in replay(groups):
        x = expected.pop(r["id"])
        assert (flag, r["n"], cap) == (x["action"], x["n"], m.mill(x["cap"]))
        assert abs(pnl / UNIT - x["pnl"]) < 1e-6
        data.append({**r, "before": cash, "net": pnl / UNIT, "flag": flag})
    assert not expected and len(data) == 280
    return sorted(data, key=lambda r: r["id"])


def costs(groups, both):
    grid = []
    prev = None
    jumps = []
    for a in range(201):
        now = replay(groups, a, a if both else 0)
        z = report(now)
        if prev is not None and z["yuan"] > prev:
            jumps.append([a, round(z["yuan"] - prev, 4)])
        grid.append(z)
        prev = z["yuan"]
    return {
        "grid": grid,
        "jumps": jumps,
        "first": next((i for i, z in enumerate(grid) if z["yuan"] <= 0), None),
    }


def possibilities(g, side):
    # Once a buyback is missed, no further sale is possible for this bond-month.
    ids = [r["id"] for r in g]
    options = {}
    for i in range((1 << len(g)) if side == "skip" else len(g) + 1):
        failures = (
            tuple(x for j, x in enumerate(ids) if (i >> j) & 1)
            if side == "skip"
            else tuple(ids[i - 1 : i])
            if i
            else ()
        )
        t = list(path(g, **{side: failures}))
        if sum(z[1] == side for z in t) != len(failures):
            continue
        value = sum(z[2] for z in t)
        n = len(failures)
        if n not in options or options[n][0] > value:
            options[n] = (value, failures)
    return options


def adversary(groups, side):
    state = {0: (0, ())}
    for g in groups:
        nxt = {}
        for count, (p, ids) in possibilities(g, side).items():
            for j, (old, w) in state.items():
                if j + count not in nxt or old + p < nxt[j + count][0]:
                    nxt[j + count] = old + p, w + ids
        state = nxt
    first = min((i for i, (value, w) in state.items() if value <= 0), default=None)
    best = first if first is not None else min(state, key=lambda i: state[i][0])
    amount, ids = state[best]
    rows = replay(groups, **{side: ids})
    assert sum(t[2] for t in rows) == amount and sum(t[1] == side for t in rows) == best
    return {
        "first": first,
        "witness": ids,
        "at": report(rows),
        "curve": {str(k): v[0] / UNIT for k, v in sorted(state.items())},
    }


def random_fails(groups, draws):
    result = {}
    for prob in (0.1, 0.25, 0.5):
        total = np.zeros(10000, dtype=np.int64)
        for g in groups:
            cash = np.full_like(total, g[0]["initial"])
            active = np.ones(10000, bool)
            for r in g:
                sold = active & (draws[r["id"]] >= prob) & (r["open"] > r["lo"])
                collect = r["open"] * 9985 * r["n"]
                pay = r["close"] * 10015 * r["n"]
                fail = sold & ((cash + collect < pay) | (r["close"] >= r["hi"]))
                delta = np.where(
                    fail,
                    collect - r["n"] * (9985 * r["terminal"] + r["coupon"]),
                    np.where(sold, collect - pay, 0),
                )
                total += delta
                cash += delta
                active &= ~fail
        result[str(prob)] = {
            "quantile": (np.quantile(total, [0.025, 0.5, 0.975]) / UNIT).tolist(),
            "loss": float(np.mean(total <= 0)),
        }
    return result


def concentration(rows, cut, levels):
    sums = Counter()
    for r, _, v, *_ in rows:
        sums[r["day"][:cut]] += v
    return {
        str(n): (sum(sums.values()) - sum(z for _, z in sums.most_common(n))) / UNIT
        for n in levels
    }


def main():
    groups = prepare()
    m.write(HERE / "groups.json.gz", groups)
    m.write(HERE / "base.json.gz", base(groups))
    rng = np.random.default_rng(284)
    draws = {r["id"]: rng.random(10000) for g in groups for r in g}
    out = {}
    for name, subset in [
        ("all", groups),
        ("new", [g for g in groups if g[0]["day"] >= NEW]),
    ]:
        rows = replay(subset)
        z = {
            "raw": sum(map(len, subset)),
            "base": report(rows),
            "both": costs(subset, True),
            "sell": costs(subset, False),
            "random": random_fails(subset, draws),
            "day": concentration(rows, 10, [1, 5, 10]),
            "month": concentration(rows, 7, [1, 3, 6]),
            "skip": adversary(subset, "skip"),
            "miss": adversary(subset, "miss"),
        }
        out[name] = z
        print(name, z["base"], z["day"], z["month"])
        for side in ["skip", "miss"]:
            print(side, z[side]["first"], z[side]["at"], z[side]["witness"][:10])
        for side in ["both", "sell"]:
            print(
                side,
                z[side]["first"],
                z[side]["jumps"][:10],
                [
                    (
                        i,
                        round(z[side]["grid"][i]["yuan"]),
                        z[side]["grid"][i]["blocked"],
                    )
                    for i in (0, 10, 25, 50, 75, 100)
                ],
            )
        print(z["random"])
    m.write(HERE / "path.json", out)


if __name__ == "__main__":
    main()
