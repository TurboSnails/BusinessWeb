"""Alternate replay from raw dates and independent 100-share Decimal accounting."""

import gzip
import json
from decimal import ROUND_HALF_UP
from decimal import Decimal as D
from math import isclose, prod
from pathlib import Path
from statistics import mean

HERE = Path(__file__).resolve().parent
PAIRS = {
    "日经 225": ("513520", "513000"),
    "标普 500": ("513500", "159612"),
    "纳指 100": ("513100", "159941"),
}
OLD = HERE.parent / "short-term-twins-2026-12-25"
NEW = HERE.parent / "short-term-qdii-transfer-2026-12-28"


def load(folder, file):
    return json.loads(gzip.decompress((folder / (file + ".json.gz")).read_bytes()))


def verify():
    data = load(OLD, "prices")
    notices = load(OLD, "evidence") | load(NEW, "evidence")
    blocked = {
        (r["code"], r["day"])
        for root in (OLD, NEW)
        for r in json.loads((root / "halts.json").read_text()).values()
        if r["tag"] in ("to_close", "until_notice")
    }
    cal = [v[0] for v in data["510300"]["rows"]]
    events = load(HERE, "events")
    results = json.loads((HERE / "results.json").read_text())["groups"]
    out = {}
    for name, pair in PAIRS.items():
        closes = {}
        vol = {}
        flags = {}
        buy = set()
        sell = set()
        for c in pair:
            flags[c] = {d for d, s, _ in notices[c]["notices"] if "溢价" in s}
            vol[c] = {}
            prev = None
            for d, _, x, *rest in data[c]["rows"]:
                p = D(x)
                vol[c][d] = D(rest[-1])
                closes[c, d] = p
                if prev and d >= "2022-06-01" and (c, d) not in blocked:
                    ref = prev / 4 if c == "159941" and d == "2022-07-05" else prev
                    if p < (ref * D("1.1")).quantize(D(".001"), ROUND_HALF_UP):
                        buy.add((c, d))
                    if p > (ref * D(".9")).quantize(D(".001"), ROUND_HALF_UP):
                        sell.add((c, d))
                prev = p
        start = max(
            cal.index("2022-06-01"), *(cal.index(min(vol[c])) + 19 for c in pair)
        )
        partial = {v["date"]: v for v in events[name]}
        checks = {p["date"]: p for p in results[name]["account"]["paths"]}
        active = []
        missed = []
        end = ""
        funds = [D(100000), D(100000)]
        counter = 0
        for j in range(start, len(cal) - 6):
            d = cal[j]
            warned = [c for c in pair if any(cal[j - 1] < v <= d for v in flags[c])]
            if len(warned) != 1:
                assert d not in partial
                continue
            w = warned[0]
            a = next(c for c in pair if c != w)
            med = {}
            for c in pair:
                x = sorted(vol[c].get(t, 0) for t in cal[j - 19 : j + 1])
                med[c] = x[9] + x[10]
            default = min(pair, key=lambda c: (-med[c], c))
            r = partial.pop(d)
            assert (w, a, default) == (r["warn"], r["pick"], r["default"])
            counter += 1
            t = cal[j + 1]
            fills = {}
            for c in pair:
                leg = r["legs"][c]
                if (c, t) not in buy:
                    assert leg["status"] == "cash"
                    fills[c] = (t, D(0), D(0), D(0))
                    continue
                u = next(v for v in cal[j + 6 : j + 27] if (c, v) in sell)
                assert (
                    leg["status"] == "sold" and leg["entry"] == t and leg["exit"] == u
                )
                k = 4 if c == "159941" and t <= "2022-07-04" < u else 1
                tick = D(".001") if c != default else 0
                cost = (closes[c, t] + tick) * D("1.001")
                final = k * (closes[c, u] - tick) * D(".999")
                fills[c] = (u, cost, final, (final - cost) * 100 / cost)
            gain = float(fills[a][-1] - fills[default][-1])
            assert (
                abs(gain - r["diff"]) < 1e-10
                and abs(float(fills[a][-1] - fills[w][-1]) - r["pair"]) < 1e-10
            )
            if d < end:
                missed.append(gain)
                continue
            plan = checks.pop(d)
            active.append([float(fills[c][-1]) for c in (a, default)])
            for h, c in enumerate([a, default]):
                u, cost, final, _ = fills[c]
                end = max(end, u)
                qty = funds[h] // (100 * cost) * 100 if cost else 0
                funds[h] += qty * (final - cost)
                assert qty == plan["qty"][h] and funds[h] == D(str(plan["assets"][h]))
            assert plan["end"] == end
        assert not partial and not checks
        diffs = [a - b for a, b in active]
        assert isclose(mean(diffs + missed), results[name]["diff"])
        frictionless_lots = [
            100 * (prod(1 + row[i] / 100 for row in active) - 1) for i in (0, 1)
        ]
        out[name] = {
            "verified": counter,
            "plans": len(diffs),
            "active": mean(diffs),
            "missed": len(missed),
            "missedMean": mean(missed),
            "fractionalDiff": frictionless_lots[0] - frictionless_lots[1],
            "assets": list(map(float, funds)),
        }
    (HERE / "audit.json").write_text(
        json.dumps(out, indent=2, ensure_ascii=False) + "\n"
    )
    print(out)


if __name__ == "__main__":
    verify()
