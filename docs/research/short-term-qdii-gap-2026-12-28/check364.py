"""Independent event replay, then post-hoc concentration checks. No new rules."""

import gzip
import json
from math import isclose, prod
from pathlib import Path
from statistics import mean

ROOT = Path(__file__).resolve().parent
INPUT = ROOT.parent / "short-term-twins-2026-12-25"
BLOCKED = {
    "159612": {
        "2025-01-10",
        "2025-01-24",
        "2025-03-14",
        "2025-03-21",
        "2025-03-25",
        "2025-03-28",
    },
    "513520": {"2026-10-08"},
}


def read(folder, key):
    return json.loads(gzip.decompress((folder / (key + ".json.gz")).read_bytes()))


def summary(rows):
    # The no-warning group from the same calendar month is only a retrospective control.
    w = [r for r in rows if r["warning"]]
    peers = {}
    for r in rows:
        if not r["warning"]:
            peers.setdefault(r["date"][:7], []).append(r["gain"])
    matched = [
        r["gain"] - mean(peers[r["date"][:7]]) for r in w if r["date"][:7] in peers
    ]
    first = [
        r["gain"]
        for j, r in enumerate(rows)
        if j >= 5 and r["warning"] and not any(v["warning"] for v in rows[j - 5 : j])
    ]
    years = {}
    for y in sorted({r["date"][:4] for r in w}):
        subset = [r["gain"] for r in w if r["date"].startswith(y)]
        years[y] = [len(subset), mean(subset)]
    return {
        "matched": [len(matched), mean(matched)],
        "first": [len(first), mean(first)],
        "years": years,
    }


def verify():
    bars = read(INPUT, "prices")
    e = read(INPUT, "evidence")
    outcomes = json.loads((ROOT / "results.json").read_text())["funds"]
    days = [r[0] for r in bars["510300"]["rows"] if r[0] >= "2022-05-31"]
    result = {}
    for c, rows in read(ROOT, "events").items():
        assert len(rows) == len(days) - 7
        close = {
            r[0]: int(r[2].replace(".", "")) for r in bars[c]["rows"] if r[0] >= days[0]
        }
        flags = {}
        prev = None
        for d in days:
            if d in close:
                if prev:
                    flags[d] = (
                        close[d] < (11 * prev + 5) // 10,
                        close[d] > (9 * prev + 5) // 10,
                    )
                prev = close[d]
            if d not in close or d in BLOCKED.get(c, set()):
                flags[d] = (False, False)
        notices = [(d, i) for d, title, i in e[c]["notices"] if "溢价" in title]
        growth = []
        free = 0
        for j, r in enumerate(rows, 1):
            news = sorted(i for d, i in notices if days[j - 1] < d <= days[j])
            assert (
                sorted(r["ann"]) == news
                and bool(news) == r["warning"]
                and days[j] == r["date"]
            )
            a = days[j + 1]
            assert r["entry"] == a
            if not flags[a][0]:
                assert r["status"] == "cash" and r["gain"] == 0
                continue
            k = j + 6
            while not flags[days[k]][1]:
                k += 1
            b = days[k]
            assert b == r["exit"] and r["status"] == "sold"
            g = close[b] * 999 / (close[a] * 1001)
            assert abs((1 - g) * 100 - r["gain"]) < 1e-10
            if news and j >= free:
                growth.append(g)
                free = k
        v = outcomes[c]["account"]
        assert len(growth) == v["n"] and isclose(
            (prod(growth) - 1) * 100, v["returnPct"]
        )
        result[c] = summary(rows)
        print(c, result[c])
    (ROOT / "audit.json").write_text(json.dumps(result, indent=2) + "\n")


if __name__ == "__main__":
    verify()
