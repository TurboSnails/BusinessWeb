"""Recompute flags, unadjusted executions and phase accounts from original inputs."""

import gzip
import json
from math import isclose, prod
from pathlib import Path
from statistics import mean

ROOT = Path(__file__).resolve().parent
OLD = ROOT.parent / "short-term-twins-2026-12-25"


def read(root, key):
    return json.load(gzip.open(root / (key + ".json.gz")))


def verify():
    bars = read(OLD, "prices") | read(ROOT, "prices")
    cal = [r[0] for r in bars["510300"]["rows"] if r[0] >= "2022-05-31"]
    blocked = {
        (a["code"], a["day"])
        for a in json.loads((ROOT / "halts.json").read_text()).values()
        if a["tag"] != "morning"
    }
    ev = read(ROOT, "evidence")
    stats = json.loads((ROOT / "results.json").read_text())["funds"]
    audit = {}
    for c, rows in read(ROOT, "events").items():
        close = {row[0]: round(float(row[2]) * 1000) for row in bars[c]["rows"]}
        buy = set()
        sell = set()
        last = 0
        for d in cal:
            if d not in close:
                continue
            div = 4 if c == "159941" and d == "2022-07-05" else 1
            if (c, d) not in blocked:
                if close[d] < (11 * last + 5 * div) // (10 * div):
                    buy.add(d)
                if close[d] > (9 * last + 5 * div) // (10 * div):
                    sell.add(d)
            last = close[d]
        notices = [(d, i) for d, title, i in ev[c]["notices"] if "溢价" in title]
        trades = []
        assert len(cal) - 7 == len(rows)
        for j, r in enumerate(rows, 1):
            news = sorted(i for d, i in notices if cal[j - 1] < d <= cal[j])
            assert (
                news == sorted(r["ann"])
                and r["warning"] == bool(news)
                and r["date"] == cal[j]
            )
            a = cal[j + 1]
            assert a == r["entry"]
            if a not in buy:
                assert r["status"] == "cash" and not r["gain"]
                trades.append((j, j, 1.0, bool(news), False))
                continue
            k = next(
                (k for k in range(j + 6, min(len(cal), j + 27)) if cal[k] in sell), None
            )
            assert r["status"] == ("marked" if k is None else "sold")
            if k is None:
                k = max(
                    i for i in range(j + 1, min(len(cal), j + 27)) if cal[i] in close
                )
            b = cal[k]
            assert b == r["exit"]
            g = close[b] * 999 / (close[a] * 1001)
            if c == "159941" and a <= "2022-07-04" < b:
                g *= 4
            assert abs(100 * (1 - g) - r["gain"]) < 1e-10
            trades.append((j, k, g, bool(news), True))
        s = stats[c]
        for news, key in [(True, "mean"), (False, "other")]:
            assert isclose(
                s[key], 100 * (1 - mean(g for _, _, g, w, _ in trades if w == news))
            )
        for i, v in enumerate([*s["phases"], s["account"]]):
            end = 0
            keep = []
            skip = []
            for j, k, g, w, ok in trades:
                if not ok or j < end:
                    continue
                if (i == 6 and w) or (i < 6 and (j - 1) % 6 == i):
                    end = k
                    keep.append(g)
                    if not w:
                        skip.append(g)
            assert len(keep) == v["n"]
            assert isclose((prod(keep) - 1) * 100, v["returnPct" if i == 6 else "base"])
            if i < 6:
                assert isclose((prod(skip) - 1) * 100, v["filtered"])
                assert v["removed"] == len(keep) - len(skip)
        audit[c] = {
            "windows": len(rows),
            "filled": sum(r[-1] for r in trades),
            "accounts": 7,
            "marked": [r["date"] for r in rows if r["status"] == "marked"],
        }
    (ROOT / "audit.json").write_text(json.dumps(audit, indent=2) + "\n")
    print(audit)


if __name__ == "__main__":
    verify()
