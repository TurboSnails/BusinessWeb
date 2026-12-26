"""Post-result diagnostics, holding the trades and control assignments fixed."""

import gzip
import json
from collections import Counter
from statistics import mean, pstdev

from run250 import HERE, RULES, save


def read(file):
    with gzip.open(HERE / file) as f:
        return json.load(f)


def main():
    data = read("audit.json.gz")
    diagnostics = {}
    for name in RULES:
        k = name[:2]
        bars = data[k]["bars"]
        events = data[k]["events"]
        other = data["HO" if k == "IO" else "IO"]["events"]
        keys = [i for i, r in events.items() if r["group"] == name[2:]]
        assert all(len(events[i][a]) == 5 for i in keys for a in ("A", "B"))
        overlap = [i for i in keys if i in other]
        assert all(events[i]["day"] == other[i]["day"] for i in overlap)
        parts = []
        for i in keys:
            a, b = bars[int(i) + 1 : int(i) + 3]
            x = a["o"]
            row = (
                [0.0, 0.0, 0.0]
                if a["blocked"]
                else [
                    (a["c"] - x) / x,
                    (b["o"] + b["div"] - a["c"]) / x,
                    (b["c"] - b["o"]) / x,
                ]
            )
            assert abs(sum(row) - events[i]["gross"]) < 1e-12
            parts.append(row)
        out = {
            "pieces": [mean(x) for x in zip(*parts, strict=True)],
            "trim_loss": mean(sorted(events[i]["gross"] for i in keys)[10:]),
            "overlap": len(overlap),
            "agree": sum(other[i]["group"] == name[2:] for i in overlap),
            "own": mean(events[i]["gross"] for i in overlap),
            "other": mean(other[i]["gross"] for i in overlap),
            "year": {},
        }
        for year in sorted({events[i]["day"][:4] for i in keys}):
            rows = [events[i] for i in keys if events[i]["day"].startswith(year)]
            out["year"][year] = {
                "n": len(rows),
                "gross": mean(r["gross"] for r in rows),
                "net": mean(r["net"] for r in rows),
            }
        for a in ("A", "B"):
            ids = [str(j) for i in keys for j in events[i][a]]
            c = Counter(ids)
            diffs = [
                (mean(events[i][f] for i in keys) - mean(events[j][f] for j in ids))
                / pstdev(e[f] for e in events.values())
                for f in ("ret", "week", "vol")
            ]
            out[a] = {
                "effective": len(ids) ** 2 / sum(v * v for v in c.values()),
                "max": max(c.values()) / len(ids),
                "diffs": diffs,
            }
        diagnostics[name] = out
        print(
            name,
            *[
                round(x * 1e4, 1)
                for x in [*out["pieces"], out["trim_loss"], out["own"], out["other"]]
            ],
            out["overlap"],
            out["agree"],
            *[round(max(map(abs, out[a]["diffs"])), 2) for a in "AB"],
        )
    save("diagnostics.json", diagnostics)


if __name__ == "__main__":
    main()
