"""Separate Decimal replay using Tencent closes. Shared intraday source, not a second tape."""

import json
import math
import sys
from decimal import ROUND_HALF_UP
from decimal import Decimal as D
from pathlib import Path

HERE = Path(__file__).resolve().parent
OIL = HERE.with_name("short-term-oil-premium-2026-12-29")
sys.path.insert(0, str(OIL))
from audit380 import equal, read, simulate

OLD = HERE.with_name("short-term-twins-2026-12-25")
NEW = HERE.with_name("short-term-qdii-concentration-2026-12-29")
PRIOR = HERE.with_name("short-term-qdii-stale-2026-12-29")


def replay(bars, i, tape, amount, key, expected, scale="60"):
    cap = D(amount)

    def quote(j, buy):
        r = bars[j]
        if not r["buy" if buy else "sell"]:
            return D(0), 0
        if key == "unlimited":
            return r["price"], 10**10
        x = tape[scale]["rows"].get(r["day"])
        if not x or r["price"] * 1000 not in range(x[0], x[1] + 1):
            return D(0), 0
        p = r["price"]
        if key == "bad":
            p = D(x[1] if buy else x[0]) / 1000
        if key == "good":
            p = D(x[0] if buy else x[1]) / 1000
        return p, 100 * int(D(x[3]) * D(".01") // 100)

    ask, limit = quote(i + 1, True)
    order = min(limit, 100 * int(cap / (ask * D("100.1")))) if limit else 0
    assert order == expected["n"]
    value = cap - ask * order * D("1.001")
    left = order
    end = min(i + 26, len(bars) - 1)
    fills = []
    for j in range(i + 6, end + 1):
        if not left:
            break
        bid, room = quote(j, False)
        n = min(room, left)
        if n:
            value += bid * D(".999") * n
            left -= n
            fills.append([bars[j]["day"], n, int(bid * 1000)])
    equal(100 * (1 - (value + left * bars[end]["price"]) / cap), expected["gain"])
    assert fills == expected["fills"] and left == expected["left"]


def run():
    tape = read(HERE, "tape")
    summary = json.loads((HERE / "results.json").read_text())
    paths = read(HERE, "paths")
    events = read(PRIOR, "events") | read(NEW, "events")
    notes = read(OLD, "evidence") | read(NEW, "evidence")
    mirror = read(OLD, "mirror") | read(NEW, "mirror")
    days = [r[0] for r in read(OLD, "prices")["510300"]["rows"] if r[0] >= "2022-06-01"]
    result = {}
    for c, data in paths.items():
        bars = []
        q = mirror[c]["rows"]
        prev = D(q["2022-05-31"][1])
        for day in days:
            p = D(q[day][1])
            closed = c == "513520" and day == "2026-10-08"
            flag = p * 100 >= 103 * D(str(notes[c]["nav"][day]))
            bars.append(
                {
                    "day": day,
                    "high": flag,
                    "price": p,
                    "buy": not closed
                    and p
                    < (prev * D("1.1")).quantize(D(".001"), rounding=ROUND_HALF_UP),
                    "sell": not closed
                    and p
                    > (prev * D(".9")).quantize(D(".001"), rounding=ROUND_HALF_UP),
                    "volume": 1,
                }
            )
            prev = p
        b = summary[c]["B"]
        tags = {
            d
            for d, t, _ in notes[c]["notices"]
            if "估值" not in t and ("停牌" in t or "复牌" in t)
        }
        simulate(bars, check=data["daily"])
        for key, opt in [
            ("double", {"fees": 20}),
            ("strict", {"forbidden": tags}),
            ("late", {"delay": 5}),
        ]:
            equal(simulate(bars, **opt)["ending"], b["hold"] + b[key])
        equal(100 * math.log(b["value"] / b["hold"]), b["before"] + b["after"])
        index = {d: i for i, d in enumerate(days)}
        tests = 0
        for size in ("100000", "1000000"):
            for r in data[size]:
                i = index[r["day"]]
                assert r["high"] == bars[i - 3]["high"] and days[i + 1] >= "2022-09-01"
                for k in ("close", "unlimited", "good", "bad"):
                    replay(bars, i, tape[c], size, k, r[k])
                    tests += 1
                for h, v in r.get("recent", {}).items():
                    replay(bars, i, tape[c], size, "close", v, h)
                    tests += 1
            for k, info in summary[c]["A"][size]["volume"].items():
                z = tape[c][k]["rows"]
                ratios = []
                for r in events[c]:
                    if (
                        r["high"]
                        and r["status"] == "sold"
                        and r["entry"] in z
                        and r["exit"] in z
                    ):
                        volume = min(z[r["entry"]][3], z[r["exit"]][3])
                        if volume == 0:
                            volume = min(
                                int(D(q[d][2])) * 100 for d in (r["entry"], r["exit"])
                            )
                        n = int(D(size) / (D(q[r["entry"]][1]) * D("100.1"))) * 100
                        ratios.append(D(n) / volume)
                assert len(ratios) == info["n"]
                assert sum(v > D(".01") for v in ratios) == info["bar"]["over1"]
                assert sum(v > 1 for v in ratios) == info["bar"]["over100"]
        result[c] = {"balances": len(bars), "replays": tests, "groups": 8}
    (HERE / "audit.json").write_text(json.dumps(result, indent=2) + "\n")
    print(result)


if __name__ == "__main__":
    run()
