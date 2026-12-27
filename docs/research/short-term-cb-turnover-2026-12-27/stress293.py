"""Paired time displacement conditional on the inventory before each original sale."""

import json
from collections import Counter
from statistics import median

from audit293 import HERE, read, replay, sell, source


def quality(bars, scale, quote, k):
    if not bars:
        return "absent"
    labels = [
        f"{u // 60:02}:{u % 60:02}"
        for start in (570, 780)
        for u in range(start + scale, start + 121, scale)
    ]
    regular = [r for r in bars if r[0] in labels]
    if [r[0] for r in regular] != labels:
        return "incomplete"
    if any(
        not (0 < l <= min(o, c) <= max(o, c) <= h and v > 0)
        for _, o, h, l, c, v in regular
    ):
        return "invalid"
    if abs(round(regular[0][1] * 1000) - quote[0]) > 1:
        return "price"
    unit = 10 if k.startswith("11") else 1
    if abs(sum(r[5] for r in bars) * unit / quote[2] - 1) > 0.030000001:
        return "volume"
    return (
        round(regular[1][1] * 1000),
        round(regular[-1][1] * 1000),
        regular[0][-1] * unit,
    )


def check(src, sales, before, scale, history):
    ds, _, tape, _, cp, _ = src
    out = {}
    flags = Counter()
    for r in sales:
        k, d = r["code"], r["day"]
        if d < "2022-08-01":
            continue
        q = tape[k, d]
        raw = history[f"{scale}-{k}"]["days"][d]
        pair = quality(raw, scale, q, k)
        if isinstance(pair, str):
            flags[pair] += 1
            continue
        a, b, v = pair
        cash, end = before[k, d]
        data = {
            "day": d,
            "code": k,
            "share": r["n"] / v,
            "laterPrice": a / 1000,
            "earlierPrice": b / 1000,
        }
        for label, o, c in [
            ("base", q[0], q[1]),
            ("sell", a, q[1]),
            ("buy", q[0], b),
            ("both", a, b),
        ]:
            flag, pnl, _, stale = sell(
                k, d, o, c, r["n"], cash, round(r["ref"] * 1000), end, ds, tape, cp
            )
            data[label] = pnl
            data[label + "Status"] = flag
            data[label + "Stale"] = stale
        assert abs(data["base"] - r["pnl"]) < 1e-6
        out[d + "_" + k] = data
    assert len(out) + sum(flags.values()) == 302
    return out, dict(flags)


def stats(t):
    return {
        "n": len(t),
        "median": median(r["share"] for r in t),
        "max": max(r["share"] for r in t),
        **{k: sum(r[k] for r in t) for k in ["base", "sell", "buy", "both"]},
        "staleBoth": sum(r["bothStale"] for r in t),
        "blockedBoth": sum(r["bothStatus"] == "blocked" for r in t),
    }


def run():
    src = source()
    sales, before, _ = replay("P", read(HERE / "events.json.gz")["P"], src)
    hist = read(HERE / "bars.json.gz")
    res = {}
    for scale in [60, 30]:
        rows, flags = check(src, sales, before, scale, hist)
        res[str(scale)] = {"rows": rows, "failed": flags}
    common = set(res["60"]["rows"]) & set(res["30"]["rows"])
    for key, z in res.items():
        rows = z["rows"]
        for part, t in [
            ("all", list(rows.values())),
            ("old", [r for r in rows.values() if r["day"] < "2023-10"]),
            ("recent", [r for r in rows.values() if r["day"] >= "2023-10"]),
            ("common", [rows[k] for k in sorted(common)]),
        ]:
            z[part] = stats(t) if t else None
            print(key, part, z[part])
        print(z["failed"])
    (HERE / "stress.json").write_text(json.dumps(res, indent=2, allow_nan=False) + "\n")


if __name__ == "__main__":
    run()
