"""Leave one control out of all pairs without selecting substitutes."""

import json
from collections import Counter
from statistics import mean

from historical252 import HERE, store
from score252 import MODES


def calculate():
    hist = json.loads((HERE / "history.json").read_text())
    scores = json.loads((HERE / "scores.json").read_text())
    out = {}
    for mode in MODES:
        sample = {}
        profits = {}
        for mo, v in scores.items():
            if "summary" not in v:
                continue
            h = hist[mo]
            pairs = h["pairs"]
            count = Counter(c for group in pairs.values() for c in group)
            y = {k: t[mode] for k, t in v["records"].items()}
            avg = mean(y[k]["net"] for k in pairs)
            removed = {
                drop: avg
                - mean(
                    mean(y[j]["gross"] for j in group if j != drop)
                    for group in pairs.values()
                )
                for drop in count
            }
            top = max(count, key=count.get)
            sample[mo] = {
                "n": len(count),
                "most": top,
                "weight": count[top] / sum(count.values()),
                "unique": mean(y[j]["gross"] for j in count),
                "min": min(removed.values()),
                "max": max(removed.values()),
            }
            for k in sorted(pairs, key=lambda k, h=h: (-h["size"][k], k))[:10]:
                t = y[k]
                assert k not in profits
                profits[k] = [
                    mo,
                    int(10000 / (t["cap"] * 1.0015))
                    * 10
                    * (t["sell"] * 0.9985 - t["buy"] * 1.0015)
                    if "sell" in t
                    else 0.0,
                ]
        total = sum(x for _, x in profits.values())
        assert (
            abs(
                total
                - sum(
                    x["summary"][mode]["profit"]
                    for x in scores.values()
                    if "summary" in x
                )
            )
            < 1e-5
        )
        best = max(profits, key=lambda k, p=profits: p[k][1])
        out[mode] = {
            "months": sample,
            "total": total,
            "largest": best,
            "remove_best": total - profits[best][1],
            "after_aug": sum(x for d, x in profits.values() if d >= "2026-09"),
            "profits": profits,
        }
    return out


if __name__ == "__main__":
    out = calculate()
    store("attribution.json", out)
    for k, x in out.items():
        print(k, x["total"], x["remove_best"], x["after_aug"], x["months"]["2026-09"])
