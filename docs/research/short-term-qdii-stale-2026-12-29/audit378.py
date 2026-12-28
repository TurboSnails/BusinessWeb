"""Reconstruct prices, warning dates, NAV alignment and all six holding schedules."""

import gzip
import json
import math
from decimal import Decimal as D
from pathlib import Path
from statistics import mean

import numpy as np

HERE = Path(__file__).resolve().parent


def read(path):
    return json.loads(gzip.decompress(path.read_bytes()))


def verify():
    positions = read(HERE / "events.json.gz")
    tests = json.loads((HERE / "results.json").read_text())
    prices = {}
    facts = {}
    halts = set()
    for key in ("short-term-twins-2026-12-25", "short-term-qdii-transfer-2026-12-28"):
        folder = HERE.with_name(key)
        prices.update(read(folder / "prices.json.gz"))
        facts.update(read(folder / "evidence.json.gz"))
        for x in json.loads((folder / "halts.json").read_text()).values():
            if x["tag"] in ["to_close", "until_notice"]:
                halts.add((x["code"], x["day"]))
    days = [r[0] for r in prices["510300"]["rows"] if r[0] >= "2022-06-01"]
    assert len(positions) == 8
    audit = {}
    for code, rows in positions.items():
        assert len(rows) == len(days) - 9 == 1082
        p = {r[0]: int(D(str(r[2])) * 1000) for r in prices[code]["rows"]}
        nav = facts[code]["nav"]
        warnings = [d for d, t, _ in facts[code]["notices"] if "溢价" in t]
        stress = halts | {
            (code, d)
            for d, t, _ in facts[code]["notices"]
            if "估值" not in t and ("停牌" in t or "复牌" in t)
        }

        def flag(k, p=p, nav=nav, code=code):
            if k < 0 or days[k] not in p or days[k] not in nav:
                return None
            div = 4 if code == "159941" and days[k] == "2022-07-04" else 1
            return D(p[days[k]]) >= D(str(nav[days[k]])) * 1030 * div

        buy = set()
        sell = set()
        last = 0
        for k, d in enumerate(days):
            if d not in p:
                continue
            div = 4 if code == "159941" and d == "2022-07-05" else 1
            if p[d] < (11 * last + 5 * div) // (10 * div):
                buy.add(k)
            if p[d] > (9 * last + 5 * div) // (10 * div):
                sell.add(k)
            last = p[d]
        trades = []
        for i, r in enumerate(rows, 3):
            assert (
                r["date"] == days[i]
                and r["source"] == days[i - 3]
                and r["entry"] == days[i + 1]
            )
            warning = any(days[i - 1] < d <= days[i] for d in warnings)
            hi = flag(i - 3)
            assert (
                warning == r["warning"]
                and hi == r["high"]
                and flag(i - 5) == r["older"]
            )
            for blocked, value, status in [
                (stress, "strict", "strictStatus"),
                (halts, "gain", "status"),
            ]:
                a = i + 1
                if a not in buy or (code, days[a]) in blocked:
                    assert r[status] == "cash" and not r[value]
                    j = i
                    g = 1.0
                else:
                    j = next(
                        (
                            k
                            for k in range(i + 6, min(i + 27, len(days)))
                            if k in sell and (code, days[k]) not in blocked
                        ),
                        None,
                    )
                    assert r[status] == ("sold" if j is not None else "marked")
                    if j is None:
                        j = max(
                            k for k in range(a, min(i + 27, len(days))) if days[k] in p
                        )
                    div = (
                        4
                        if code == "159941" and days[a] <= "2022-07-04" < days[j]
                        else 1
                    )
                    g = p[days[j]] * div * 999 / (p[days[a]] * 1001)
                    assert abs((1 - g) * 100 - r[value]) < 1e-10
                    if value == "gain":
                        assert days[j] == r["exit"]
            trades.append((i, j, g, hi, warning))
        s = tests[code]
        diff = 100 * (
            mean(g for _, _, g, h, _ in trades if h is False)
            - mean(g for _, _, g, h, _ in trades if h)
        )
        assert abs(diff - s["diff"]) < 1e-10
        delta = 100 * mean((bool(h) - w) * (1 - g) for _, _, g, h, w in trades)
        assert abs(delta - s["avg"]) < 1e-10
        for offset in range(7):
            keep = []
            end = 0
            for i, j, g, h, w in trades[offset::6] if offset < 6 else trades:
                if i < end or j == i or (offset == 6 and not h):
                    continue
                end = j
                keep.append((g, h, w))
            ret = 100 * (math.prod(x[0] for x in keep) - 1)
            if offset == 6:
                assert (
                    len(keep) == s["account"]["n"]
                    and abs(ret - s["account"]["returnPct"]) < 1e-9
                )
            else:
                x = s["phases"][offset]
                assert abs(x["base"] - ret) < 1e-9 and x["n"] == len(keep)
                for key, k in [("rule", 1), ("notice", 2)]:
                    assert (
                        abs(
                            x[key]
                            - 100 * (math.prod(t[0] for t in keep if not t[k]) - 1)
                        )
                        < 1e-9
                    )
        # Direct Bartlett estimate and a post-hoc breakdown of overlapping dates.
        high = [r for r in rows if r["high"]]
        rest = [r for r in rows if r["high"] is False]
        influence = np.zeros(len(rows))
        for group, sign in [(high, 1), (rest, -1)]:
            avg = mean(r["gain"] for r in group)
            for r in group:
                influence[days.index(r["date"]) - 3] = (
                    sign * (r["gain"] - avg) / len(group)
                )
        variance = sum(
            (1 - abs(k) / 26)
            * np.dot(influence[abs(k) :], influence[: len(rows) - abs(k)])
            for k in range(-25, 26)
        )
        assert abs(diff / math.sqrt(variance) - s["t"]) < 1e-9
        sub = [r for r in high if "nav" in r]
        audit[code] = {
            "n": len(rows),
            "t": s["t"],
            "soldWithNav": len(sub),
            "price": -mean(r["free"] for r in sub),
            "nav": mean(r["nav"] for r in sub),
            "resid": mean(r["residual"] for r in sub),
            "years": {
                y: sum(r["date"].startswith(y) for r in high)
                for y in ("2022", "2023", "2024", "2025", "2026")
            },
        }
    a, b = positions["513520"], positions["513000"]
    together = [(r, t) for r, t in zip(a, b, strict=True) if r["high"] and t["high"]]
    assert all(r["date"] == t["date"] for r, t in together)
    audit["shared"] = {
        "n": len(together),
        "gain": [mean(t[k]["gain"] for t in together) for k in [0, 1]],
    }
    print(audit["shared"], audit["513520"], audit["513000"])
    (HERE / "audit.json").write_text(json.dumps(audit, indent=2) + "\n")


if __name__ == "__main__":
    verify()
