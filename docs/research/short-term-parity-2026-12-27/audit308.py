"""Rebuild tickets and payoffs from exchange XML with decimal price arithmetic."""

from collections import defaultdict
from datetime import date
from decimal import ROUND_HALF_UP
from decimal import Decimal as D
from statistics import mean

import numpy as np

from source308 import load, read, save


def cents(amount):
    return int((amount * 100).to_integral_value(rounding=ROUND_HALF_UP))


def xml_cross(daily, chains):
    n = 0
    for day, x in daily.items():
        for k, values in x["rows"].items():
            z = chains[k[2:6]][day][k]
            for j, col in enumerate([0, 6, 7, 3, 4, 5]):
                assert D(str(values[j])) == D(str(z[col])) * (10000 if col == 4 else 1)
            n += 1
    return n


def recalc(r, daily, chains):
    y = r["ym"]
    sig, buy, exp = r["signal"], r["entry"], r["expiry"]
    f, c, p = r["ids"]
    m = 200 if f.startswith("IM") else 300
    lots = m // 100
    yesterday = chains[y][sig]
    strikes = {int(t.split("-")[-1]) for t in yesterday if t.startswith(c[:6] + "-C-")}
    k = min(strikes, key=lambda j: (abs(j - yesterday[f][7]), j))
    assert c.endswith("-C-" + str(k)) and p.endswith("-P-" + str(k))

    def price(day, key, pos):
        return D(str(daily[day]["rows"][key][pos]))

    keys = [f, c, p]
    for t in keys:
        assert daily[sig]["rows"][t][3] >= lots and daily[sig]["rows"][t][5] > 0
        assert daily[buy]["rows"][t][3] >= lots
    prior = [price(sig, t, 1) for t in keys]
    op = [price(buy, t, 0) for t in keys]
    final = price(exp, f, 2)
    assert price(exp, c, 2) == max(final - k, 0) and price(exp, p, 2) == max(
        k - final, 0
    )
    diff = prior[0] + prior[2] - prior[1] - k
    forward = op[0] + op[2] - op[1] - k
    assert cents(diff) == r["spread"] and cents(forward) == r["openGap"]
    direction = 1 if diff < 0 else -1
    sign = [direction, -direction, direction]
    funds = cents(
        D(m * k)
        * ((date.fromisoformat(exp) - date.fromisoformat(buy)).days + 1)
        / 18250
    )
    threshold = cents(prior[0] * m * 3 / 10000) + lots * 6400 + funds + 120 * m
    assert r["gate"] == threshold
    limits = [a + s * D("0.4") for a, s in zip(prior, sign, strict=True)]
    for variant in "AB":
        z = r[variant]
        yes = bool(diff) and (variant == "A" or abs(cents(diff) * m) > threshold)
        assert z["sent"] == yes
        fill = []
        for q, h, l in zip(op, sign, limits, strict=True):
            viable = yes and (variant == "A" or h * q <= h * l)
            value = q + h * D("0.4")
            if variant == "B":
                value = min(l, value) if h > 0 else max(l, value)
            fill.append(value if viable and value >= D("0.2") else None)
        assert [cents(t) if t else None for t in fill] == z["fills"]
        fee = 3000 * lots * sum(bool(t) for t in fill[1:])
        due = (
            400
            * lots
            * sum(bool(fill[j]) and price(exp, keys[j], 2) > 0 for j in [1, 2])
        )
        if fill[0]:
            fee += cents(fill[0] * m / 10000)
            due += cents(final * m / 5000)
        assert (fee, due) == (z["fees"], z["delivery"])
        for day, net in z["path"].items():
            value = 0
            for j, t in enumerate(fill):
                if t:
                    mark = price(day, keys[j], 2)
                    value += cents((mark - t) * m * sign[j])
            assert net == value - fee - (
                (due + funds) if any(fill) and day == exp else 0
            )
        assert net == z["net"]
    book = chains[y][buy]
    impossible = []
    for t, h, l in zip(keys, sign, limits, strict=True):
        best = D(str(book[t][2 if h == 1 else 1]))
        if h * (best - l) > 0:
            impossible.append(t)
    bottom = book[f][2] - k - book[c][1] + book[p][2]
    top = book[f][1] - k - book[c][2] + book[p][1]
    return {
        "ym": y,
        "key": r["key"],
        "entry": buy,
        "limits": [cents(t) for t in limits] if r["B"]["sent"] else None,
        "unreachable": impossible if r["B"]["sent"] else [],
        "bounds": [round(bottom * 100), round(top * 100)],
    }


def run():
    daily = load("daily.json.gz")
    data = read("chains.json.gz")
    rows = load("events.json.gz")
    stats = load("results.json")
    checks = []
    groups = defaultdict(list)
    for r in rows:
        checks.append(recalc(r, daily, data))
        groups[r["key"]].append(r)
    audit = {
        "days": len(daily),
        "records": xml_cross(daily, data),
        "checks": len(checks),
        "groups": {},
    }
    for k, g in groups.items():
        xs = [v for v in checks if v["key"] == k]
        legs = [z for z in g if z["B"]["sent"]]
        stuck = [t for t in xs if t["unreachable"]]
        audit["groups"][k] = {
            "same": sum(r["openGap"] * r["spread"] > 0 for r in g),
            "oracle": sum((r["oracle"] or 0) > 0 for r in g),
            "possible": len(legs) - len(stuck),
            "unreachable": len(stuck),
            "spansZero": sum(t["bounds"][0] < 0 < t["bounds"][1] for t in xs),
            "stuckMonths": [r["ym"] for r in stuck],
        }
        for variant in "AB":
            s = stats[k + variant]
            audit["groups"][k]["outside" + variant] = sum(
                not data[r["ym"]][r["entry"]][code][2]
                <= price / 100
                <= data[r["ym"]][r["entry"]][code][1]
                for r in g
                for code, price in zip(r["ids"], r[variant]["fills"], strict=True)
                if price
            )

            pnl = [r[variant]["net"] for r in g]
            assert abs(mean(pnl) / 100 - s["mean"]) < 1e-8 and round(
                s["net"] * 100
            ) == sum(pnl)
            centered = np.array(pnl) - mean(pnl)
            t = sum(pnl) * 2 / np.linalg.norm(np.convolve(centered, np.ones(4)))
            assert abs(t - s["t"]) < 1e-9
            nav = 500000000
            curve = []
            for r in g:
                curve.extend(nav + v for v in r[variant]["path"].values())
                nav += r[variant]["net"]
            dd = (
                min(
                    np.array([500000000, *curve])
                    / np.maximum.accumulate([500000000, *curve])
                )
                - 1
            )
            assert abs(s["dd"] - dd) < 1e-10
    save("audit.json", audit)
    save("bounds.json.gz", checks)
    print(audit)


if __name__ == "__main__":
    run()
