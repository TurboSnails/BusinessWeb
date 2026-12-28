"""Recreate disclosures, executions and interval estimates without the study engine."""

import bisect
import gzip
import json
from decimal import ROUND_HALF_UP
from decimal import Decimal as D
from math import isclose, log
from pathlib import Path
from statistics import mean, median

import numpy as np

HERE = Path(__file__).resolve().parent
RAW = HERE.parent / "short-term-twins-2026-12-25"
ALT = HERE.parent / "short-term-qdii-transfer-2026-12-28"


def load(path, name):
    return json.loads(gzip.decompress((path / f"{name}.json.gz").read_bytes()))


def close(a, b):
    assert isclose(a, b, abs_tol=1e-7, rel_tol=1e-9), (a, b)


def match(days, code, home, quotes, notices):
    halted = {
        r["day"]
        for r in json.loads((home / "halts.json").read_text()).values()
        if r["code"] == code and r["tag"] in {"to_close", "until_notice"}
    }
    signals = set()
    for d, title, _ in notices:
        if "溢价" in title:
            t = bisect.bisect_left(days, d)
            if 0 < t < len(days) - 6:
                signals.add(t)
    sell = set()
    buy = []
    prices = []
    for i, d in enumerate(days):
        x = D(quotes[d][1]) if d in quotes else None
        if i and x and d not in halted:
            ref = prices[-1] / (4 if code == "159941" and d == "2022-07-05" else 1)
            if x > (ref * D(".9")).quantize(D(".001"), rounding=ROUND_HALF_UP):
                sell.add(i)
            if x < (ref * D("1.1")).quantize(D(".001"), rounding=ROUND_HALF_UP):
                buy.append(i)
        prices.append(x or prices[-1])
    result = {}
    for t in sorted(signals):
        row = []
        for sale in (t + 1, t + 2):
            due = sale + 5
            if due >= len(days) or sale not in sell:
                row.append(
                    ("short" if due >= len(days) else "blocked", 0.0, None, None)
                )
                continue
            funds = prices[sale] * D(".999")
            idx = bisect.bisect_left(buy, due)
            if idx == len(buy):
                status = "marked"
                end = len(days) - 1
                quantity = funds / prices[-1]
            else:
                end = buy[idx]
                status = "late" if end > due else "on"
                quantity = funds / (prices[end] * D("1.001"))
            row.append((status, 10000 * log(quantity), sale, end))
        result[t] = row
    return result


def independently_sample(values):
    n = len(values)
    rng = np.random.default_rng(372)
    estimates = []
    for _ in range(9999):
        begin = rng.integers(0, n, (n + 25) // 26)
        idx = (begin[:, None] + np.arange(26)).ravel()[:n] % n
        a = values[idx]
        if np.isfinite(a).any():
            estimates.append(float(np.nanmean(a)))
    return np.quantile(estimates, [0.025, 0.975])


def run():
    days = [d[0] for d in load(RAW, "prices")["510300"]["rows"] if d[0] >= "2022-05-31"]
    quotes = load(RAW, "mirror") | load(ALT, "mirror")
    old = load(RAW, "evidence")
    evidence = old | load(ALT, "evidence")
    events = json.loads((HERE / "events.json").read_text())
    results = json.loads((HERE / "results.json").read_text())
    combined = json.loads((HERE / "pooled.json").read_text())
    n = len(days) - 8
    panel = {}
    out = {}
    for code, records in events.items():
        pairs = match(
            days,
            code,
            RAW if code in old else ALT,
            quotes[code]["rows"],
            evidence[code]["notices"],
        )
        assert set(records) == {days[t] for t in pairs}
        panel[code] = np.full(n, np.nan)
        active = [1, 1]
        chosen = {"A": [], "B": [], "all": []}
        for t, legs in pairs.items():
            r = records[days[t]]
            delta = legs[1][1] - legs[0][1]
            close(delta, r["delta"])
            if t <= n:
                panel[code][t - 1] = delta
                chosen["all"].append(delta)
            for i, (status, value, sale, end) in enumerate(legs):
                side = r[["one", "two"][i]]
                key = "AB"[i]
                assert side["status"] == status
                close(value, side["bp"])
                if sale:
                    assert side["sell"] == days[sale] and side["exit"] == days[end]
                accepted = bool(sale and t >= active[i])
                assert r.get(key, False) == accepted
                if accepted:
                    chosen[key].append(delta)
                    active[i] = end
                elif t >= active[i] and status == "blocked":
                    active[i] = t + i + 1
        for k, x in chosen.items():
            s = results[code]["paired"][k]
            assert len(x) == s["n"]
            close(mean(x), s["mean"])
            close(median(x), s["median"])
            close(mean(sorted(x)[:-3]), s["trim"])
        a = results[code]["paired"]["A"]
        completed = [
            r["delta"]
            for r in records.values()
            if r.get("A") and r["two"]["status"] != "marked"
        ]
        out[code] = {
            "count": len(pairs),
            "full": len(chosen["all"]),
            "A": a["n"],
            "B": len(chosen["B"]),
            "withoutMarked": mean(completed),
        }
    for kind, r in combined.items():
        codes = [c for c in panel if kind == "all" or (c in old) == (kind == "old")]
        x = np.array([panel[c] for c in codes])
        count = np.isfinite(x).sum(axis=0)
        y = np.divide(
            np.nansum(x, axis=0), count, out=np.full(n, np.nan), where=count > 0
        )
        assert int(count.sum()) == r["n"] and int((count > 0).sum()) == r["days"]
        close(np.nanmean(y), r["mean"])
        assert np.allclose(independently_sample(y), r["interval"], rtol=0, atol=1e-7)
    (HERE / "audit.json").write_text(json.dumps(out, indent=2, allow_nan=False) + "\n")
    print(
        "verified",
        sum(x["count"] for x in out.values()),
        "paired records and three intervals",
    )


if __name__ == "__main__":
    run()
