"""Independent Tencent opening-leg check and literal year signs for study L-222."""

import gzip
import json
from bisect import bisect_right
from collections import defaultdict
from itertools import pairwise, product
from math import prod
from statistics import mean

import pandas as pd

from sources222 import HERE
from windows222 import save

OLD = HERE.parent / "short-term-etf-dividend-2026-12-25"


def data(name):
    return json.loads(gzip.decompress((OLD / (name + ".json.gz")).read_bytes()))


def main():
    f = pd.read_csv(HERE / "windows.csv", dtype={"code": str})
    h = pd.read_csv(HERE / "legs.csv.gz", dtype={"code": str})
    snap = data("quotes")
    facts = data("facts")
    result = json.loads((HERE / "results.json").read_text())["tests"]
    summary = {}
    for k, r in result.items():
        tape = snap[k]["bars"]
        days = sorted(snap["510300"]["bars"])
        actions = facts[k]["actions"]
        sub = h[h.code == k]
        checks = []
        for a in sub.itertuples():
            i = bisect_right(days, a.announced)
            if a.label == "event":
                assert days[i + a.shift] == a.entry
            start = days.index(a.entry)
            assert days[start + 5] == a.exit and a.filled
            c = sum(x[2] for x in actions if a.entry < x[1] <= a.exit)
            assert abs(c - a.dividend) < 1e-10 and a.shares == 1
            buy = tape[a.entry][0]
            sell = tape[a.exit][0]
            daily = [tape[d][0] for d in days[start : start + 6]]
            ratio = prod(end / begin for begin, end in pairwise(daily)) + c / buy
            checks.append(
                (
                    abs(a.buy - buy),
                    abs(a.sell - sell),
                    abs(ratio * 9992 / 10008 - 1 - a.net),
                )
            )
        maxima = list(map(max, zip(*checks, strict=True)))
        assert max(maxima) < 1e-12
        x = f[f.code == k]
        p = {}
        for key in "AB":
            grouped = defaultdict(float)
            for a in x.itertuples():
                grouped[a.announced[:4]] += a.net - getattr(a, key)
            actual = sum(grouped.values())
            outcomes = [
                sum(w * y for w, y in zip(signs, grouped.values(), strict=True))
                for signs in product((1, -1), repeat=len(grouped))
            ]
            p[key] = sum(v >= actual - 1e-12 for v in outcomes) / len(outcomes)
            assert abs(p[key] - r["tests"][key]["p"]) < 1e-12
        summary[k] = {
            "legs": len(sub),
            "max_errors": maxima,
            "p": p,
            "cash_events": int((sub.dividend > 0).sum()),
            "gross_replay": mean(x.gross),
        }
    save("verify.json", summary)
    print(summary)


if __name__ == "__main__":
    main()
