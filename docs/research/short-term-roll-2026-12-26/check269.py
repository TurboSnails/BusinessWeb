"""Independent numerical checks on the shared daily panel, without importing roll269."""

import csv
import gzip
import json
from collections import Counter, defaultdict
from decimal import ROUND_HALF_UP
from decimal import Decimal as D
from pathlib import Path

import numpy as np

base = Path(__file__).resolve().parent


def verify():
    bars = defaultdict(dict)
    with gzip.open(base / "contracts.csv.gz", "rt") as f:
        for r in csv.DictReader(f):
            bars[r["code"]][r["day"]] = {
                k: D(v) for k, v in r.items() if k not in ("code", "day")
            }
    data = json.loads(gzip.decompress((base / "months.json.gz").read_bytes()))
    summary = json.loads((base / "results.json").read_text())
    report = {}
    for key, rows in data.items():
        c = key[:2]
        mult = 200 if c in ("IC", "IM") else 300
        sgn = 1 if key.endswith("A") else -1
        near = sorted(k for k in bars if k.startswith(c) and "1811" <= k[2:] <= "2612")
        assert len(rows) == len(near) == (53 if c == "IM" else 98)
        nav = D(3000000)
        pnl = []
        count = Counter()
        for code, e in zip(near, rows, strict=True):
            m = int(code[-2:])
            nxt = c + str(int(code[2:4]) + (m == 12)) + f"{m % 12 + 1:02}"
            n, f = bars[code], bars[nxt]
            dates = sorted(n)[-11:]
            assert (
                e["days"] == dates
                and e["near"] == code
                and e["far"] == nxt
                and e["month"] == code[2:]
            )
            assert e["expiry"] == dates[-1] and dates[-1][2:6] == code[2:]
            oi = [f[d]["oi"] > n[d]["oi"] for d in dates]
            assert all(
                int(f[d]["oi"] - n[d]["oi"]) == g
                for d, g in zip(dates, e["oiGap"], strict=True)
            )
            cross = [i for i in range(1, 11) if oi[i] and not oi[i - 1]]
            if sgn < 0 and (not cross or cross[0] > 7):
                assert e["status"] == "idle" and nav == D(str(e["account"]))
                if code[2:] != "2612":
                    count[
                        "alreadyAbove" if oi[0] else ("late" if cross else "none")
                    ] += 1
                pnl.append(0)
                continue
            idx = 1 if sgn > 0 else cross[0] + 1
            a, b = dates[idx], dates[-2]
            p = dates[idx - 1]
            assert (e["status"], e["signal"], e["start"], e["end"]) == ("done", p, a, b)
            assert min(t[p]["volume"] for t in (n, f)) >= 100
            assert sum(t[p]["settle"] for t in (n, f)) * mult <= 2 * nav
            assert all(
                t[d]["volume"] > 0
                and abs(t[d]["open"] - t[d]["pre_settle"])
                < D(".095") * t[d]["pre_settle"]
                for d in (a, b)
                for t in (n, f)
            )

            def cost(d, n=n, f=f, mult=mult):
                return sum(
                    (t[d]["open"] * mult * D("0.0001")).quantize(
                        D(".01"), rounding=ROUND_HALF_UP
                    )
                    + D("0.4") * mult
                    for t in (n, f)
                )

            def spread(d, field, n=n, f=f):
                return f[d][field] - n[d][field]

            start = spread(a, "open")
            for d, mark in zip(dates[idx:-1], e["marks"], strict=True):
                value = (
                    nav
                    - cost(a)
                    + sgn * mult * (start - spread(d, "open" if d == b else "settle"))
                )
                if d == b:
                    value -= cost(b)
                margin = (n[d]["settle"] + f[d]["settle"]) * mult / 2 if d != b else 0
                assert (
                    d == mark[0]
                    and value == D(str(mark[1]))
                    and margin == D(str(mark[2]))
                    and value >= margin
                ), (key, d, value, margin, mark)
            gross = sgn * mult * (start - spread(b, "open"))
            net = gross - cost(a) - cost(b)
            for name, number in [
                ("net", net),
                ("gross", gross),
                ("roll", net + 2 * cost(b)),
                ("double", 2 * net - gross),
            ]:
                assert abs(float(number) - e["metrics"]["open"][name]) < 1e-6
            nav += net
            assert nav == D(str(e["account"]))
            pnl.append(int(100 * net))
        assert pnl.pop() == round(summary["december"][key]["net"] * 100)
        stats = summary["rules"][key]
        assert sum(pnl) == round(100 * stats["total"])
        z = np.array(pnl) / 100
        size = len(z)
        kernel = np.maximum(
            0, 1 - np.abs(np.subtract.outer(np.arange(size), np.arange(size))) / 7
        )
        t = z.sum() / np.sqrt((z - z.mean()) @ kernel @ (z - z.mean()))
        assert abs(t - stats["t"]) < 1e-9
        starts = np.random.default_rng(269).integers(
            0, size, size=(19999, -(-size // 6))
        )
        x = np.asarray(pnl, dtype=np.int64)
        totals = sum(
            x[(starts[:, : (size + 5 - i) // 6] + i) % size].sum(axis=1)
            for i in range(6)
        )
        p = (1 + np.sum(totals >= 2 * x.sum())) / 20000
        assert p == stats["p"] and np.allclose(
            np.quantile(totals, [0.025, 0.975]) / (100 * size), stats["ci"]
        )
        report[key] = {
            "months": len(rows) - 1,
            "trades": sum(e["status"] == "done" for e in rows[:-1]),
            "idle": dict(count),
            "p": float(p),
        }
    assert 8 * min(e["p"] for e in report.values()) >= 1 and all(
        e["holm"] == 1 and not e["watch"] for e in summary["rules"].values()
    )
    return report


if __name__ == "__main__":
    print(json.dumps(verify()))
