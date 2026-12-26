"""Symmetric post hoc reduction for each complete old/new bond comparison."""

import json
from collections import defaultdict

from fetch262 import ETF, HERE, ORIG, read, save
from replay262 import detail, months, paths


def aggregate(groups, weights):
    total = defaultdict(float)
    for uid, items in groups.items():
        for key, v in items.items():
            total[key] += weights[uid] * (v["buy"] + v["sell"]) / v["volume"]
    return total


def run(name, orders):
    div = int(name.split("_")[-1])
    bound = 1 / div
    groups = {}
    records = {}
    for r in orders:
        if r["status"] != "fill" or r["leg"] != "M":
            continue
        u = r["uid"]
        v = {}
        tr = detail(name, "NMR", r, v)
        for side in ["buys", "sales"]:
            for p in r[side]:
                key = (r["code"], p["date"], p["time"])
                assert key not in v
                v[key] = {
                    "volume": p["volume"],
                    "buy": p["qty"] if side == "buys" else 0,
                    "sell": p["qty"] if side == "sales" else 0,
                }
        groups[u] = v
        records[u] = tr
    initial = aggregate(groups, dict.fromkeys(groups, 1.0))
    weights = {}
    rows = []
    lookup = {
        m: {
            "scenario": name,
            "month": m,
            "n": 0,
            "limited": 0,
            "original": 0.0,
            "cost": 0.0,
            "pnl": 0.0,
            "vs_old": 0.0,
            "vs_etf": 0.0,
            "limited_diff": 0.0,
            "unlimited_diff": 0.0,
        }
        for m in months(name)
    }
    for u, v in groups.items():
        a = records[u]
        key = max((key for key in v if key[0] != ETF), key=initial.get)
        w = min(1, bound / initial[key])
        weights[u] = w
        limited = w < 1 - 1e-10
        difference = a["pnl"] - a["mixed_mid"]
        etf = a["pnl"] - a["etf_mid"]
        fields = {
            "n": 1,
            "limited": int(limited),
            "original": a["cost"],
            "cost": w * a["cost"],
            "pnl": w * a["pnl"],
            "vs_old": w * difference,
            "vs_etf": w * etf,
            "limited_diff": difference if limited else 0.0,
            "unlimited_diff": 0.0 if limited else difference,
        }
        rows.append(
            dict(
                scenario=name,
                uid=u,
                entry=a["entry"],
                code=a["code"],
                peers=a["peers"],
                worst_code=key[0],
                day=key[1],
                time=key[2],
                ratio=initial[key],
                weight=w,
                **fields,
            )
        )
        m = lookup[a["entry"][:7]]
        for col, x in fields.items():
            m[col] += x
    adjusted = aggregate(groups, weights)
    top = max(x for key, x in adjusted.items() if key[0] != ETF)
    assert top <= bound + 1e-10
    etf_top = max(x for key, x in adjusted.items() if key[0] == ETF)
    values = list(lookup.values())
    total = {k: sum(x[k] for x in values) for k in fields}
    total.update(paths([x["vs_old"] for x in values]))
    total.update(
        top=top,
        etf_max=etf_top,
        etf_over=sum(
            key[0] == ETF and x > bound + 1e-10 for key, x in adjusted.items()
        ),
        annual={
            y: sum(x["vs_old"] for x in values if x["month"].startswith(y))
            for y in sorted({m[:4] for m in lookup})
        },
    )
    total["without_year"] = {y: total["vs_old"] - v for y, v in total["annual"].items()}
    return rows, values, total


def main():
    out = {}
    rows = []
    values = []
    for name, b in read(ORIG / "books.json.gz").items():
        if name.endswith("_0"):
            continue
        cases, m, z = run(name, b["NMR"]["orders"])
        rows.extend(cases)
        values.extend(m)
        out[name] = z
        print(
            name,
            z["limited"],
            z["n"],
            round(z["cost"] / z["original"], 3),
            *[
                round(z[k])
                for k in [
                    "pnl",
                    "vs_old",
                    "vs_etf",
                    "avg",
                    "lo",
                    "hi",
                    "trim3",
                    "limited_diff",
                    "unlimited_diff",
                ]
            ],
            z["etf_over"],
        )
    save("capacity.csv", rows)
    save("common.csv", values)
    (HERE / "capacity.json").write_text(
        json.dumps(out, indent=2, allow_nan=False) + "\n"
    )


if __name__ == "__main__":
    main()
