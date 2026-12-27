"""Recompute on the Tencent feed with separate calendar and inference calculations."""

import gzip
import json
import unittest
from collections import defaultdict
from datetime import date
from decimal import Decimal as D
from statistics import mean

import numpy as np

from sale314 import ROOT, RULES, bounds, gain, holm, load, next_sell


class Audit(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.rows = json.loads(gzip.decompress((ROOT / "orders.json.gz").read_bytes()))
        cls.res = json.loads((ROOT / "results.json").read_text())
        cls.original = load("checks")
        cls.other = load("alt")

    def test_census(self):
        self.assertEqual(len({x["code"] for x in self.rows}), 371)
        self.assertEqual(len({x["day"] for x in self.rows}), 284)
        self.assertEqual(self.res["delay"], [])
        self.assertEqual(self.res["checks"]["qq"], {"n": 371, "different": []})

    def test_deferral(self):
        self.assertEqual(bounds(120003), (96002, 144004))
        dates = list(range(7))
        self.assertEqual(
            next_sell(
                dates,
                {0: (0, 100000, 1), 1: (80000, 81000, 1), 3: (64801, 65000, 1)},
                0,
            ),
            (3, 64801, 2),
        )
        self.assertEqual(next_sell(dates, {0: (0, 100000, 1)}, 0), (6, 0, 6))
        with self.assertRaises(ValueError):
            next_sell([0, 1], {0: (0, 100000, 1)}, 0)
        self.assertLess(gain(100, 100, 3), 0)

    def test_other_vendor(self):
        for row in self.rows:
            k = row["code"]
            q = self.other[k] if k in self.other else self.original["checks"][k]["qq"]
            d, n = q[1][:2]
            self.assertEqual((d[0], n[0]), (row["day"], row["end"]))
            days = D((date.fromisoformat(n[0]) - date.fromisoformat(d[0])).days)
            o, c, z = D(d[1]), D(d[2]), D(n[1])
            carry = 1 + D(".02") * days / 365
            for key, spread in {
                "NO": z - o * carry,
                "CO": c - o,
                "NC": z - c * carry,
                "cap": z - c * carry if o == 130 else 0,
            }.items():
                base = D("9.985") * spread
                self.assertAlmostEqual(row["diff"][key], float(base))
                extra = (
                    D(0)
                    if (key == "cap" and o != 130)
                    else D(".05") * (c if key == "CO" else z)
                )
                self.assertAlmostEqual(row["stress"][key], float(base - extra))

    def test_rate(self):
        e = next(r for r in self.rows if r["code"] == "123291")
        self.assertAlmostEqual(e["weight"], 0.038604778)
        self.assertAlmostEqual(sum(r["weight"] for r in self.rows), 11.860640796)
        for row in self.rows:
            self.assertAlmostEqual(row["weight"], row["rate"] * 1000 / 100)

    def test_annual_and_inference(self):
        rng = np.random.default_rng(314)
        groups = rng.integers(0, 53, (49999, 18))
        idx = np.arange(53)
        cov = np.maximum(0, 1 - abs(idx[:, None] - idx) / 3)
        for k in RULES:
            tests = self.res["tests"][k]
            daily = defaultdict(list)
            for r in self.rows:
                daily[r["day"]].append(r)
            for unit in ["ticket", "application"]:
                x = np.zeros(53)
                weights = np.zeros(53)
                vals = []
                for day, z in daily.items():
                    index = (int(day[:4]) - 2022) * 12 + int(day[5:7]) - 8
                    if unit == "ticket":
                        scores = [mean(r["diff"][k] for r in z)]
                    else:
                        scores = [r["diff"][k] * r["rate"] * 10 for r in z]
                    vals.extend(scores)
                    x[index] += sum(scores)
                    weights[index] += len(scores)
                self.assertAlmostEqual(mean(vals), tests[unit]["avg"])
                centered = x - mean(vals) * weights
                self.assertAlmostEqual(
                    sum(vals) / (centered @ cov @ centered) ** 0.5, tests[unit]["t"]
                )
                test = centered - mean(vals) * weights
                draws = (test[groups] + test[(groups + 1) % 53]).sum(axis=1) + test[
                    (groups[:, :-1] + 2) % 53
                ].sum(axis=1)
                self.assertAlmostEqual((1 + sum(draws >= 0)) / 50000, tests[unit]["p"])
            self.assertFalse(tests["passStat"])
        self.assertEqual(
            holm({"a": 0.02, "b": 0.021, "c": 0.5}), {"a": 0.06, "b": 0.06, "c": 0.5}
        )

    def test_hour(self):
        for scale in ("60", "5"):
            z = [r for r in self.rows if "low" in r["checks"].get(scale, {})]
            check = self.res["checks"][scale]
            self.assertEqual(len(z), check["n"])
            diffs = []
            for r in z:
                p = r["checks"][scale]
                self.assertLessEqual(p["delta"], r["diff"]["NO"] + 0.011)
                diffs.append(p["delta"] * r["weight"])
            self.assertAlmostEqual(mean(diffs), check["stress"][1])

    def test_concentration(self):
        audit = json.loads((ROOT / "audit.json").read_text())
        self.assertEqual(audit["closes"], {})
        self.assertAlmostEqual(
            audit["all"]["gain"], audit["below"]["gain"] + audit["cap"]["gain"]
        )
        for y, values in audit["years"].items():
            z = [r for r in self.rows if r["day"][:4] != y]
            self.assertAlmostEqual(
                values["leave"][1], mean(r["diff"]["NO"] * r["weight"] for r in z)
            )

    def test_notices(self):
        hits = json.loads(gzip.decompress((ROOT / "notices.json.gz").read_bytes()))
        self.assertEqual(set(hits), set(self.original["issues"]))
        self.assertTrue(all(v.get("match") for v in hits.values()))
        for k, item in hits.items():
            expected = D(str(self.original["issues"][k]["rate"]))
            self.assertEqual(
                item.get("match", False), expected in map(D, item.get("values", []))
            )
        self.assertTrue(hits["123291"]["match"])
        self.assertTrue(hits["113712"]["match"])


if __name__ == "__main__":
    unittest.main()
