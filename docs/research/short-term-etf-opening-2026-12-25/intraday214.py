"""First-bar bounds retain the size and both days of the original order."""

from collections import Counter
from functools import lru_cache

from fetch214 import HERE, PREV, START, read, write
from match214 import EVENTS, Q, cash, net


def grid(m):
    return [
        f"{i // 60:02d}:{i % 60:02d}"
        for start in (570, 780)
        for i in range(start + m, start + 121, m)
    ]


def check(bars, q, m):
    if not bars:
        return {"issues": ["absent"]}
    o, c, h, l, vol, _ = q
    issues = []
    if [b[0] for b in bars] != grid(m):
        issues.append("grid")
    if not all(
        0 < lo <= min(a, z) <= max(a, z) <= hi and v >= 0 for _, a, hi, lo, z, v in bars
    ):
        issues.append("ohlc")
    if bars[0][0] != grid(m)[0] or bars[0][-1] <= 0:
        issues.append("first")
    if bars[0][1] != o:
        issues.append("open")
    if bars[-1][4] != c:
        issues.append("close")
    if max(b[2] for b in bars) != h or min(b[3] for b in bars) != l:
        issues.append("range")
    shares = sum(b[-1] for b in bars)
    delta = shares / 100 / vol - 1
    if abs(shares - 100 * vol) > max(100, vol):
        issues.append("volume")
    return {
        "issues": issues,
        "delta": delta,
        "first": bars[0],
        "close_gap": bars[-1][4] - c,
    }


def impact(k, t, a, x, first, second):
    b, s = t["buy"], t["sell"]
    c = cash(k, x)
    assert t["end"] == x and t["qty"] and abs(t["net"] - net(b, s, c)) < 1e-10
    mid = net(first[4], s, c)
    late = net(first[4], second[4], c)
    vol = min(first[-1], second[-1])
    return {
        "opening": t["net"],
        "gross": t["gross"],
        "buy": mid - t["net"],
        "sell": late - mid,
        "later": late,
        "later_gross": (second[4] + c) / first[4] - 1,
        "worst": net(first[2], second[3], c),
        "best": net(first[3], second[2], c),
        "pressure": t["qty"] / vol,
        "limit": t["qty"] <= 0.05 * vol,
        "volume": vol,
        "qty": t["qty"],
    }


def main():
    tape = read(HERE / "intraday.json.gz")
    minutes = read(PREV / "minute.json.gz")
    details = {}
    checks = {}

    @lru_cache(None)
    def validate(k, d, m):
        key = f"{k}-{m}"
        row = check(tape[key]["bars"][d], Q[k]["bars"][d], m)
        checks.setdefault(str(m), {})[k + "_" + d] = row
        return row

    for m, start in START.items():
        records = []
        for e in EVENTS:
            a, x, k, p = e["entry"], e["ex"], e["code"], e["peer"]
            if a < start:
                continue
            row = {"code": k, "entry": a, "ex": x, "peer": p}
            for label, code, orders in [
                ("self", k, e["trades"]),
                ("other", p, e["controls"]),
            ]:
                if not code:
                    continue
                t = orders["open"]
                v, w = validate(code, a, m), validate(code, x, m)
                flags = sorted(set(v["issues"] + w["issues"]))
                if t["end"] != x or not t["qty"]:
                    flags.append("timing")
                row[label] = {"flags": flags}
                if set(flags) - {"close", "grid"}:
                    continue
                z = impact(code, t, a, x, v["first"], w["first"])
                row[label].update(z)
                if label == "self" and code in minutes and a in minutes[code]["bars"]:
                    r = [minutes[code]["bars"][d].get("09:30") for d in (a, x)]
                    if all(
                        b and b[4] > 0 and b[0] == Q[code]["bars"][d][0]
                        for b, d in zip(r, (a, x))
                    ):
                        small = min(b[4] for b in r)
                        row["minute"] = {
                            "ratio": z["volume"] / small,
                            "limit": t["qty"] <= 0.05 * small,
                        }
            records.append(row)
        print(m, len(records), Counter(",".join(r["self"]["flags"]) for r in records))
        details[str(m)] = records
    write(HERE / "diagnostic.json.gz", {"checks": checks, "details": details})


if __name__ == "__main__":
    main()
