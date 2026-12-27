"""Mechanical adverse and favourable envelopes, retaining the entry and exit legs."""

import json
from decimal import Decimal as D
from itertools import product
from statistics import mean

from quotes326 import HERE, SIDE, WINS, trade

CASES = ["first", "lag", "wide"]


def sequences(key):
    if key == "first":
        return [(0, 0)]
    if key == "lag":
        return [(0, 0), (0, 1), (1, 0)]
    if key == "wide":
        return list(product(range(4), repeat=2))
    raise KeyError(key)


def extreme(q, i, j, worst):
    high = (SIDE[i] > 0) == worst
    k = 1 if high else 2
    if not q["valid"]:
        return q["daily"][k]
    p = q["bars"][j][k]
    if (high and q["delta"][k] < 0) or (not high and q["delta"][k] > 0):
        return q["daily"][k]
    return p


def envelope(tape, w, mode, worst):
    q = [tape[k] for k in w["keys"]]
    choices = sequences(mode)
    best = None
    for a, b in product(choices, repeat=2):
        p = [
            D(str(extreme(v, i, j, worst)))
            for i, (v, j) in enumerate(zip(q, a + b, strict=True))
        ]
        r = trade(p)
        if best is None or (
            r["net"] < best["net"] if worst else r["gross"] > best["gross"]
        ):
            best = r | {"slots": list(a + b) if w["valid"] else None}
    return best


def summarize(values):
    return {
        "mean": mean(values),
        "wins": sum(v > 0 for v in values),
        "trim": mean(sorted(values)[:-2]),
        "worst": min(values),
    }


def main():
    z = json.loads((HERE / "results.json").read_text())
    results = {}
    for m in CASES:
        details = []
        for r in z["rows"]:
            p = envelope(z["tape"], r["cny"], m, True)
            v = {
                "year": r["year"],
                "low": p,
                "diff": p["net"] - D(str(r["cny"]["runs"]["open"]["net"])),
            }
            if all(r[n]["valid"] for n in WINS):
                v["other"] = {k: envelope(z["tape"], r[k], m, False) for k in WINS[1:]}
                for label, i, j in [
                    ("near", "before", "after"),
                    ("term", "june", "sept"),
                ]:
                    v[label] = (
                        p["net"] - (v["other"][i]["gross"] + v["other"][j]["gross"]) / 2
                    )
            details.append(v)
        stats = {}
        for label, s in [
            ("all", details),
            ("ten", details[:10]),
            ("early", details[:4]),
            ("recent", details[4:10]),
        ]:
            stats[label] = {
                k: summarize([x["low"][k] for x in s]) for k in ["net", "double"]
            }
            stats[label]["diff"] = mean(x["diff"] for x in s)
        for k in ["near", "term"]:
            stats[k] = summarize([x[k] for x in details if k in x])
        results[m] = {"stats": stats, "rows": details}
        print(
            m,
            [
                (
                    k,
                    round(v["net"]["mean"]),
                    v["net"]["wins"],
                    round(v["net"]["trim"]),
                    round(v["double"]["mean"]),
                )
                for k, v in stats.items()
                if "net" in v
            ],
            *[round(stats[k]["mean"]) for k in ["near", "term"]],
        )
    (HERE / "stress.json").write_text(
        json.dumps(results, indent=2, default=float, allow_nan=False) + "\n"
    )


if __name__ == "__main__":
    main()
