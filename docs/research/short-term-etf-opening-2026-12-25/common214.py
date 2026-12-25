"""Compare only identical orders across first-bar resolutions, no re-selection."""

import pandas as pd

from fetch214 import HERE, read, write
from summarize214 import aggregate, describe


def align(details, strict):
    def valid(z):
        return "later" in z and (not strict or not z["flags"])

    panels = {
        m: {(e["code"], e["entry"]): e for e in details[m] if valid(e["self"])}
        for m in ("5", "30", "60")
    }
    same = sorted(set.intersection(*(set(x) for x in panels.values())))
    rows = []
    for k, a in same:
        point = {m: d[k, a] for m, d in panels.items()}
        base = point["5"]["self"]
        pair = all(valid(e.get("other", {})) for e in point.values())
        r = {
            "code": k,
            "entry": a,
            "open": base["opening"],
            "peer": point["5"]["peer"] if pair else None,
        }
        if pair:
            r["pair_open"] = base["opening"] - point["5"]["other"]["gross"]
        for m, e in point.items():
            z = e["self"]
            assert z["opening"] == r["open"]
            r["both_" + m] = z["later"]
            r["buy_" + m] = z["buy"]
            r["sell_" + m] = z["sell"]
            r["capacity_" + m] = z["limit"]
            if pair:
                r["pair_" + m] = z["later"] - e["other"]["later_gross"]
        rows.append(r)
    z = pd.DataFrame(rows)
    d = aggregate(z)
    p = aggregate(z[z.peer.notna()])
    groups = {
        key: describe(d[key])
        for key in [
            "open",
            "both_5",
            "both_30",
            "both_60",
            "sell_5",
            "sell_30",
            "sell_60",
        ]
    }
    return {
        "n": len(z),
        "days": len(d),
        "pairs": int(z.peer.notna().sum()),
        "pairdays": len(p),
        "avg": d.mean().to_dict(),
        "small": {m: int(z["capacity_" + m].sum()) for m in panels},
        "intervals": groups,
        "rows": rows,
    }


if __name__ == "__main__":
    data = read(HERE / "diagnostic.json.gz")["details"]
    result = {key: align(data, key == "strict") for key in ["strict", "loose"]}
    write(HERE / "common.json", result)
    for k, r in result.items():
        print(
            k,
            r["n"],
            r["days"],
            r["pairs"],
            r["pairdays"],
            r["small"],
            {
                u: round(v * 10000, 2)
                for u, v in r["avg"].items()
                if "capacity" not in u
            },
        )
