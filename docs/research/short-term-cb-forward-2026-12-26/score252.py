"""One evaluation path for old orders and prospectively saved observations."""

import json
from statistics import mean

from historical252 import HERE, m, store

LABELS = [
    f"{i // 60:02}:{i % 60:02}"
    for start in [570, 780]
    for i in range(start + 5, start + 121, 5)
]
HALT = {
    "123267": {
        "2026-12-24": "https://static.cninfo.com.cn/finalpage/2026-12-11/1225719328.PDF"
    },
    "123261": {
        "2026-07-27": "https://disc.static.szse.cn/download/disc/disk03/finalpage/2026-07-25/4a8372bf-0de4-44e7-ab0d-8ed19fbc1c47.PDF"
    },
}
MODES = ("open", "five")


def inspect(k, day, rows, quote):
    if not quote:
        return {"check": "halt" if HALT.get(k, {}).get(day) else "missing"}
    o, c, v = quote
    if min(o, c, v) <= 0:
        return {"check": "missing"}
    x = {"open": o, "close": c, "check": "labels"}
    if [r[0] for r in rows] != LABELS:
        return x
    if (
        not all(
            0 < l <= min(a, b) <= max(a, b) <= h and n >= 0 for _, a, h, l, b, n in rows
        )
        or min(rows[0][-1], rows[1][-1]) <= 0
    ):
        return x | {"check": "invalid"}
    if abs(rows[0][1] - o) > 0.0010001:
        return x | {"check": "open"}
    ratio = sum(r[-1] for r in rows) * (10 if k.startswith("11") else 1) / v
    if abs(ratio - 1) > 0.050000001:
        return x | {"check": "volume", "ratio": ratio}
    return x | {"check": "ok", "five": rows[1][1], "ratio": ratio}


def evaluate(ref, mode, entry, exits):
    cap = min(m.mill(ref) * 105 // 100, m.bound(ref, True))
    t = {"cap": cap / 1000}
    if entry["check"] == "halt":
        return t | {"status": "halt", "gross": 0.0, "net": 0.0, "double": 0.0}
    if mode not in entry:
        return t | {"status": "unknown_entry"}
    price = entry[mode]
    if m.mill(price) > cap or m.mill(price) >= m.bound(ref, True):
        return t | {
            "status": "limit",
            "quote": price,
            "gross": 0.0,
            "net": 0.0,
            "double": 0.0,
        }
    t["buy"] = price
    for j, (day, prev, b) in enumerate(exits):
        if b["check"] != "halt":
            if mode not in b:
                return t | {"status": "unknown_exit", "day": day}
            p = b[mode]
            if m.mill(p) > m.bound(prev, False):
                break
        if j == 10:
            p = 0.0
            break
    else:
        return t | {"status": "pending"}
    return t | {
        "status": "closed" if p else "writeoff",
        "end": day,
        "sell": p,
        "gross": p / price - 1,
        "net": p * 0.9985 / (price * 1.0015) - 1,
        "double": p * 0.997 / (price * 1.003) - 1,
    }


def summary(pairs, size, records):
    good = [
        k
        for k, v in pairs.items()
        if all("net" in records[x][a] for x in [k, *v] for a in MODES)
    ]
    s = {"n": len(pairs), "common": len(good), "lost": sorted(set(pairs) - set(good))}
    if not good:
        return s
    for mode in MODES:
        own = [records[k][mode] for k in good]
        other = [records[x][mode] for k in good for x in pairs[k]]
        avg = mean(t["net"] for t in own)
        ref = mean(t["gross"] for t in other)
        tickets = sorted(pairs, key=lambda k: (-size[k], k))[:10]
        tr = [records[k][mode] for k in tickets]
        profit = (
            sum(
                int(10000 / (t["cap"] * 1.0015))
                * 10
                * (t["sell"] * 0.9985 - t["buy"] * 1.0015)
                for t in tr
                if "sell" in t
            )
            if all("net" in t for t in tr)
            else None
        )
        s[mode] = {
            "filled": sum("sell" in t for t in own),
            "net": avg,
            "ref": ref,
            "diff": avg - ref,
            "same": avg - mean(t["net"] for t in other),
            "double": mean(t["double"] for t in own) - ref,
            "profit": profit,
        }
    s["change"] = s["five"]["diff"] - s["open"]["diff"]
    for reason in ("lost_fill", "gained_fill", "both"):
        s[reason] = sum(
            r["five"]["net"] - r["open"]["net"]
            for k in good
            if (r := records[k])
            and (
                "lost_fill"
                if "buy" not in r["five"] and "buy" in r["open"]
                else "gained_fill"
                if "buy" not in r["open"] and "buy" in r["five"]
                else "both"
            )
            == reason
        ) / len(good)
    assert (
        abs(
            sum(s[key] for key in ["lost_fill", "gained_fill", "both"])
            - s["five"]["net"]
            + s["open"]["net"]
        )
        < 1e-10
    )
    return s


def historical():
    hist = json.loads((HERE / "history.json").read_text())
    bars = m.read(HERE / "five.json.gz")
    results = {}
    for mo, g in hist.items():
        records = {}
        for k, q in g["daily"].items():
            d, e = g["entry"], g["target"]

            def bar(day, k=k, q=q):
                return inspect(k, day, bars[k]["days"][day], q.get(day))

            r = {"entry": bar(d), "prior": q[g["signal"]][1]}
            exits = []
            if e <= "2026-12-25":
                r["exit"] = bar(e)
                exits = [(e, q[max(x for x in q if x < e)][1], r["exit"])]
            for mode in MODES:
                r[mode] = evaluate(r["prior"], mode, r["entry"], exits)
            assert [r["open"].get(x) for x in ("buy", "sell")] == g["prior"][k]
            records[k] = r
        item = {"records": records}
        if e <= "2026-12-25":
            item["summary"] = summary(g["pairs"], g["size"], records)
        results[mo] = item
    return results


def aggregate(results):
    rows = [
        v["summary"] for v in results.values() if v.get("summary", {}).get("common")
    ]
    if not rows:
        return {}
    ans = {}
    for mode in MODES:
        ans[mode] = {
            k: mean(x[mode][k] for x in rows)
            for k in ["net", "ref", "diff", "same", "double"]
        }
        if len(rows) > 1:
            ans[mode]["trim"] = mean(sorted(x[mode]["diff"] for x in rows)[:-1])
    for k in ["change", "both", "lost_fill", "gained_fill"]:
        ans[k] = mean(x[k] for x in rows)
    return ans


if __name__ == "__main__":
    x = historical()
    store("scores.json", x)
    a = aggregate(x)
    store("means.json", a)
    for k, r in x.items():
        print(
            k,
            [
                (z, t, v[t]["check"])
                for z, v in r["records"].items()
                for t in ["entry", "exit"]
                if t in v and v[t]["check"] != "ok"
            ],
        )
        if "summary" in r:
            s = r["summary"]
            print(
                s["common"],
                s["lost"],
                *[
                    round(s[v][j] * 100, 3)
                    for v in MODES
                    for j in ["net", "ref", "diff"]
                ],
            )
    print(a)
