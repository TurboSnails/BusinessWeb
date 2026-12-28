"""Unit cases for continuous ranges, settlement and archive integration."""

import itertools
import unittest

import numpy as np
import pandas as pd
from audit354 import sweep
from lottery354 import HERE, N, counts, enumerate_wins, read, simulate, stats
from render354 import render


class Tests(unittest.TestCase):
    def test_all_small_layouts(self):
        for size in range(3, 9):
            for hit in itertools.product([0, 1], repeat=size):
                a = np.flatnonzero(hit)
                for w in range(1, size + 1):
                    for step in {1, w}:
                        blocks = [
                            sum(hit[j : j + w]) for j in range(0, size - w + 1, step)
                        ]
                        expected = np.bincount(blocks).tolist()
                        self.assertEqual(counts(size, a, w, step), expected)
                        if len(a):
                            self.assertEqual(sweep(size, a, w, step), expected)

    def test_leading_zero(self):
        n, h = enumerate_wins(
            {"first": 1000, "last": 2012, "wins": 2, "suffix": ["003", "0088"]}
        )
        self.assertEqual(n, 1013)
        self.assertEqual(h.tolist(), [3, 1003])

    def test_overlap(self):
        with self.assertRaises(AssertionError):
            enumerate_wins({"first": 1, "last": 100, "wins": 11, "suffix": ["2", "12"]})

    def test_cluster(self):
        self.assertEqual(counts(10, np.array([0, 1, 2, 9]), 3), [4, 2, 1, 1])

    def test_pay_before_release(self):
        z = pd.DataFrame(
            {
                "pay": ["a", "b"],
                "listing": ["b", "c"],
                "gain": [5, -1],
                "mu": [1.0, 1.0],
                "zero": [0.0, 0.0],
                "expected": [5, -1],
                "rate": [1, 1],
                "alignedZero": [0, 0],
                "alignedMu": [1.0, 1.0],
            }
        )
        a = simulate(z, [np.ones(N), np.ones(N)])
        self.assertEqual(a["peak"], [2000] * 4)
        self.assertEqual(a["avg"], 4.0)

    def test_issue_cash(self):
        z = pd.read_csv(HERE / "issues.csv")
        self.assertEqual(len(z), 359)
        self.assertEqual(z.code.nunique(), 359)
        self.assertTrue((z["sub"] < z.pay).all() and (z.pay < z.listing).all())
        self.assertTrue(z.sold.all())
        self.assertAlmostEqual(
            (
                (z.open * 9.985 - 1000 - z.days * 20 / 365) * z.wins * 1000 / z.units
            ).sum(),
            z.expected.sum(),
        )

    def test_repaired(self):
        a = read(HERE / "draws.json.gz")
        self.assertEqual(a["113666"]["last"] - a["113666"]["first"] + 1, 10120074274)
        self.assertIn("1217216405", a["123203"]["draw"])
        self.assertNotIn("suffix", a["127067"])

    def test_stats(self):
        z = pd.read_csv(HERE / "issues.csv")
        r = read(HERE / "results.json")
        self.assertEqual(stats(z)["months"], 48)
        self.assertAlmostEqual(stats(z)["t"], r["stats"]["t"])
        self.assertTrue(r["watch"])
        self.assertLessEqual(r["stats"]["p"], 0.05)
        self.assertGreater(min(r["stress"].values()), 0)
        for k, v in r["simulation"].items():
            self.assertAlmostEqual(
                v["noHit"], read(HERE / "audit.json")["periods"][k]["hitCounts"][0]
            )
            self.assertLess(abs(v["avg"] - v["theory"]), 5 * v["se"])

    def test_viewer(self):
        h, d = render()
        self.assertEqual(h, (HERE / "viewer.html").read_text())
        self.assertEqual(d, (HERE / "RESULTS.md").read_text())
        self.assertNotIn("__DATA__", h)


if __name__ == "__main__":
    unittest.main()
