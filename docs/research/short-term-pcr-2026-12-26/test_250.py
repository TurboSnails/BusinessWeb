import csv
import json
import unittest
from fractions import Fraction
from statistics import mean, median

import numpy as np

from audit250 import read
from extract250 import summarize
from run250 import HERE, RULES, STRESS, estimate
from trades250 import classify, match, trade


class Audit(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.panel = read("audit.json.gz")
        cls.books = read("accounts.json.gz")
        cls.summary = json.loads((HERE / "results.json").read_text())

    def test_roll(self):
        rows = [
            ["IO2402-C-3000", "", "", "", "22", "", "15", "2"],
            ["IO2402-P-3000", "", "", "", "5", "", "2", "2"],
            ["小计", "", "", "", "27", "", "17"],
        ]
        prev = {"IO2401-P-3000": 10, "IO2402-C-3000": 13}
        result, _ = summarize("2024-01-22", rows, prev)
        self.assertEqual(result[0][2:], [22, 5, 15, 2, 13, 0, 2, 1, 10])
        rows[2][4] = "28"
        with self.assertRaises(AssertionError):
            summarize("2024-01-22", rows, prev)

    def test_ties(self):
        a = {"cv": 2, "pv": 3, "co": 2, "po": 3, "old_c": 1, "old_p": 1}
        self.assertEqual(classify([1] * 10 + [2] * 10, a), "")
        self.assertEqual(classify([1] * 20, a), "HU")
        self.assertEqual(classify([1] * 20, a | {"old_p": 3, "old_c": 2}), "")

    def test_all_labels(self):
        with (HERE / "counts.csv").open() as f:
            raw = list(csv.DictReader(f))
        for k, p in self.panel.items():
            data = [r for r in raw if r["product"] == k]
            ratio = [Fraction(int(r["pv"]), int(r["cv"])) for r in data]
            events = list(p["events"].values())
            self.assertEqual(len(events), len(data) - 23)
            for i, e in enumerate(events, 20):
                r = data[i]
                self.assertEqual(r["day"], e["day"])
                v = "H" if ratio[i] > median(ratio[i - 20 : i]) else "L"
                u = Fraction(int(r["po"]), int(r["co"])) > Fraction(
                    int(r["old_p"]), int(r["old_c"])
                )
                self.assertEqual(e["group"], v + ("U" if u else "D"))

    def test_matching(self):
        for p in self.panel.values():
            events = p["events"]
            for i, e in events.items():
                for a, axis in [("A", 0), ("B", 1)]:
                    self.assertEqual(len(set(e[a])), 5)
                    for j in e[a]:
                        self.assertTrue(4 <= abs(j - int(i)) <= 252)
                        f = events[str(j)]
                        self.assertEqual(e["group"][axis], f["group"][axis])
                        self.assertNotEqual(e["group"][1 - axis], f["group"][1 - axis])
            for i in list(events)[::87]:
                e = events[i]
                for a, axis in [("A", 0), ("B", 1)]:
                    pool = [
                        j
                        for j, r in events.items()
                        if 4 <= abs(int(j) - int(i)) <= 252
                        and e["group"][axis] == r["group"][axis]
                        and e["group"] != r["group"]
                    ]

                    def rank2(j, x, ids=(*pool, i), events=events):
                        vals = [events[h][x] for h in ids]
                        return sum(
                            2 * (u < events[j][x]) + (u == events[j][x]) for u in vals
                        )

                    dist = {
                        j: sum(
                            abs(rank2(j, x) - rank2(i, x))
                            for x in ("ret", "week", "vol")
                        )
                        for j in pool
                    }
                    near = sorted(
                        pool,
                        key=lambda j, ds=dist, ref=int(i): (
                            ds[j],
                            abs(int(j) - ref),
                            int(j),
                        ),
                    )[:5]
                    self.assertEqual(list(map(int, near)), e[a])

    def test_distance_tie(self):
        rows = {
            i: {"group": "HU" if i == 100 else "HD", "ret": 1, "week": 0, "vol": 0}
            for i in [104, 95, 96, 105, 94, 106, 100]
        }
        match(rows)
        self.assertEqual(rows[100]["A"], [96, 104, 95, 105, 94])

    def test_ex_date(self):
        x = [None, {"o": 3, "blocked": False, "div": 2}, {"c": 3, "div": 0.3}]
        self.assertAlmostEqual(trade(x, 0, fee=0), 0.1)
        x[1]["blocked"] = True
        self.assertEqual(trade(x, 0), 0)

    def test_returns_and_controls(self):
        for k, r in self.summary.items():
            p = self.panel[k[:2]]
            bars = p["bars"]
            ev = p["events"]
            sample = [(int(i), e) for i, e in ev.items() if e["group"] == k[2:]]
            for i, e in sample:
                b, c = bars[i + 1 : i + 3]
                net = (
                    0
                    if b["d"] == "2024-10-08"
                    else (c["c"] * 0.9995 + c["div"]) / b["o"] / 1.0005 - 1
                )
                self.assertAlmostEqual(net, e["net"])
            for a in ("A", "B"):
                z = mean(
                    e["net"] - mean(ev[str(j)]["gross"] for j in e[a])
                    for _, e in sample
                )
                self.assertAlmostEqual(z, r[a]["diff"])

    def test_replay(self):
        for k in RULES:
            p = self.panel[k[:2]]
            bars = p["bars"]
            dates = {b["d"]: i for i, b in enumerate(bars)}
            for h, b in self.books[k].items():
                kw = STRESS[h]
                f = kw.get("fee", 0.0005)
                tick = kw.get("tick", 0.0)
                wealth = np.full(len(bars), 100000.0)
                used = set()
                for t in b["orders"]:
                    i = dates[t["start"]]
                    j = dates[t["end"]]
                    self.assertEqual(j, i + 1)
                    self.assertEqual(i - dates[t["signal"]], 1 + kw.get("lag", 0))
                    self.assertNotEqual(t["start"], "2024-10-08")
                    self.assertEqual(t["qty"] % 100, 0)
                    self.assertNotIn((i, t["slot"]), used)
                    used.add((j, t["slot"]))
                    paid = (bars[i]["o"] + tick) * (1 + f)
                    wealth[i] += (bars[i]["c"] - paid) * t["qty"]
                    wealth[j:] += (
                        (bars[j]["c"] - tick) * (1 - f) + bars[j]["div"] - paid
                    ) * t["qty"]
                np.testing.assert_allclose(wealth, b["equity"], atol=1e-6, rtol=0)

    def test_hac(self):
        a = np.array([0, 1, 11, 22])
        b = np.array([[4, 18], [10, 18], [10, 18], [30, 31]])
        y = np.sin(np.arange(35))
        ref = y[b].mean()
        v = np.zeros(35)
        v[a] = (y[a] - y[a].mean()) / 4
        for i in b.flat:
            v[i] -= (y[i] - ref) / 8
        variance = sum(
            v[i] * v[j] * max(0, 1 - abs(i - j) / 21)
            for i in range(35)
            for j in range(35)
        )
        starts = np.array([[34, 17], [33, 34], [8, 15], [9, 11]])
        z = estimate(a, b, y, y, starts)
        self.assertAlmostEqual(z["t"], z["diff"] / variance**0.5)
        sims = [
            sum(v[(i + u) % 35] for u in range(21))
            + sum(v[(j + u) % 35] for u in range(14))
            for i, j in starts
        ]
        self.assertAlmostEqual(z["p"], (1 + sum(x >= z["diff"] for x in sims)) / 5)
