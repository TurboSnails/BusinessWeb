"""Rebuild from Tencent closes with Decimal cash. Volume limits are diagnostics only."""

import gzip
import json
import math
from decimal import ROUND_HALF_UP
from decimal import Decimal as D
from pathlib import Path
from statistics import mean

HERE = Path(__file__).resolve().parent
OLD = HERE.with_name("short-term-twins-2026-12-25")
STOP = {
    "501018": {"2026-03-26", "2026-03-24", "2026-03-03", "2026-01-30"},
    "160723": {"2026-03-26", "2026-03-24"},
    "161129": {"2026-03-26", "2026-03-24", "2025-04-23"},
}


def read(d, k):
    return json.loads(gzip.decompress((d / (k + ".json.gz")).read_bytes()))


def equal(a, b):
    assert math.isclose(float(a), float(b), abs_tol=1e-8, rel_tol=1e-10), (a, b)


def limit(x, r):
    return (x * D(r)).quantize(D(".001"), rounding=ROUND_HALF_UP)


def fill_limit(volume, cap):
    return volume * cap // 10000 * 100


def panel(c, days, second, first, nav):
    rows = []
    prev = D(second["2017-12-29"][1])
    for d in days:
        today = second.get(d)
        q = D(today[1]) if today else prev
        available = bool(today and d not in STOP[c])
        units = int(first[d][5]) if today else 0
        if today:
            equal(q, first[d][2])
            assert abs(int(D(today[2])) * 100 - units) < 101, (c, d, units, today[2])
        rows.append(
            {
                "day": d,
                "price": q,
                "volume": units,
                "high": q >= D("1.03") * D(str(nav[d])) if today and d in nav else None,
                "buy": available and q < limit(prev, "1.1"),
                "sell": available and q > limit(prev, "0.9"),
            }
        )
        prev = q
    return rows


def check_a(rows, details, s):
    assert len(details) == len(rows) - 9
    a = []
    b = []
    for i, r in enumerate(details, 3):
        hb = rows[i - 3]["high"]
        assert rows[i]["day"] == r["date"] and hb == r["high"]
        j = i + 1
        if rows[j]["buy"]:
            k = next(k for k in range(i + 6, len(rows)) if rows[k]["sell"])
            assert k <= i + 26 and rows[k]["day"] == r["exit"] and r["status"] == "sold"
            gain = 100 - 100 * rows[k]["price"] * 999 / (rows[j]["price"] * 1001)
        else:
            gain = D(0)
            assert r["status"] == "cash"
        equal(gain, r["gain"])
        if hb is not None:
            (a if hb else b).append(gain)
    equal(mean(a) - mean(b), s["diff"])
    equal(mean(a), s["high"]["gain"])


def simulate(rows, cap=None, delay=3, fees=10, forbidden=(), check=None):
    buy = 1 + D(fees) / 10000
    sell = 2 - buy
    capital = D(100000)
    initial = units = int(capital // rows[0]["price"]) // 100 * 100
    spare = cash = capital - initial * rows[0]["price"]
    goal = True
    pending = False
    history = []
    orders = []
    partial = blocks = 0
    for i, r in enumerate(rows):
        p = r["price"]
        if i > delay:
            known = rows[i - delay - 1]["high"]
            if known is not None and goal == known:
                goal = not known
                pending = True
        action = "hold"
        if pending:
            side = "buy" if goal else "sell"
            want = int(cash // (p * buy)) // 100 * 100 if goal else units
            if not want:
                pending = False
            elif not r[side] or r["day"] in forbidden:
                blocks += 1
                action = "blocked"
            else:
                amount = (
                    min(want, fill_limit(r["volume"], cap)) if cap is not None else want
                )
                pending = amount < want
                partial += int(pending)
                if amount:
                    action = side
                    orders.append(
                        {
                            "day": r["day"],
                            "side": side,
                            "amount": amount,
                            "volume": r["volume"],
                            "ratio": amount / r["volume"],
                        }
                    )
                    units += amount if goal else -amount
                    cash += (-buy if goal else sell) * p * amount
        assert units >= 0 and cash >= 0
        value = units * p + cash
        if check:
            v = check[i]
            assert (v["day"], v["action"], v["units"], v["target"]) == (
                r["day"],
                action,
                units,
                goal,
            )
            equal(v["cash"], cash)
            equal(v["value"], value)
            equal(v["hold"], spare + initial * p)
        history.append([float(value), units, float(cash)])
    return {
        "curve": history,
        "ending": history[-1][0],
        "blocks": blocks,
        "partial": partial,
        "orders": orders,
        "pending": pending,
    }


def run():
    s = json.loads((HERE / "results.json").read_text())
    events = read(HERE, "events")
    daily = read(HERE, "daily")
    days = [r[0] for r in read(OLD, "prices")["510300"]["rows"] if r[0] >= "2018-01-02"]
    raw = read(HERE, "prices")
    qq = read(HERE, "mirror")
    ev = read(HERE, "evidence")
    out = {}
    archive = {}
    for c, x in s.items():
        rows = panel(
            c, days, qq[c]["rows"], {v[0]: v for v in raw[c]["rows"]}, ev[c]["nav"]
        )
        check_a(rows, events[c], x["A"])
        account = simulate(rows, check=daily[c])
        b = x["B"]
        tags = {
            d
            for d, t, _ in ev[c]["notices"]
            if "估值" not in t and ("停牌" in t or "复牌" in t)
        }
        for k, params in [
            ("late", {"delay": 5}),
            ("strict", {"forbidden": tags}),
            ("double", {"fees": 20}),
        ]:
            equal(simulate(rows, **params)["ending"], b["hold"] + b[k])
        equal(math.log(b["value"] / b["hold"]) * 100, b["before"] + b["after"])
        orders = account["orders"]
        q = {
            "plans": len(events[c]),
            "daily": len(rows),
            "n": len(orders),
            "max": max(orders, key=lambda r: r["ratio"]),
            "overTotal": sum(v["ratio"] > 1 for v in orders),
            "over1": sum(v["ratio"] > 0.01 for v in orders),
            "caps": {},
        }
        archive[c] = {}
        for cap in [100, 10, 1]:
            check = simulate(rows, cap=cap)
            archive[c][cap] = check
            q["caps"][cap] = {
                k: check[k] for k in ("ending", "partial", "blocks", "pending")
            }
        out[c] = q
        print(c, q)
    (HERE / "audit.json").write_text(json.dumps(out, indent=2) + "\n")
    (HERE / "capacity.json.gz").write_bytes(
        gzip.compress(json.dumps(archive, separators=(",", ":")).encode(), mtime=0)
    )


if __name__ == "__main__":
    run()
