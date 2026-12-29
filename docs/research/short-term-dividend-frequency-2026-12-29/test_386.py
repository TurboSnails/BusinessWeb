import json
import unittest

import numpy as np
import pandas as pd
from positions386 import HERE, timing
from study386 import COLS, aggregate, digest, gate, miss, sample


class Coverage(unittest.TestCase):
    def test_weekend(self):
        # May 1 to June 1 (Sat); exclude a weekday from the 22 business days.
        days = pd.bdate_range("2019-05-01", "2019-06-30").delete([6, 7])
        self.assertEqual(list(timing(days, 0)), [("20", 20, True), ("M", 21, False)])

    def test_month_end(self):
        days = pd.bdate_range("2021-01-29", "2021-03-20")
        self.assertEqual(list(timing(days, 0)), [("20", 20, True), ("M", 21, False)])

    def test_anniversary(self):
        days = pd.bdate_range("2022-07-01", "2022-09-01")
        self.assertEqual(list(timing(days, 0)), [("20", 20, False), ("M", 21, True)])

    def test_uniform(self):
        draws = sample(np.random.default_rng(7), 20, 30000)
        self.assertTrue((np.diff(np.sort(draws), axis=1) > 0).all())
        np.testing.assert_allclose(
            np.bincount(draws.ravel()) / len(draws), 0.5, atol=0.012
        )

    def test_without_replacement(self):
        self.assertEqual(miss(10, 1), 0)
        self.assertEqual(miss(20, 1), 0.5)
        self.assertEqual(miss(20, 0), 1)

    def test_union_within_year(self):
        turn = {k: 0.5 if k in COLS[:3] else 1 for k in COLS}
        year = aggregate([turn] * 6)
        self.assertAlmostEqual(year["chance"], 1 - 1 / 64)
        self.assertEqual(year["net"], 6)

    def test_gate(self):
        a = {
            "net": 200,
            "stress": 1,
            "conflict": 0,
            "bad": 0,
            "annual": {"2020": {"net": 200, "median": 1, "chance": 0.5}},
        }
        self.assertTrue(gate(a))
        self.assertFalse(gate({**a, "conflict": 0.0001}))
        a["annual"]["2020"]["median"] = 0
        self.assertFalse(gate(a))

    def test_artifacts(self):
        d = json.loads((HERE / "results.json").read_text())
        self.assertEqual(d["hash"], digest())
        for r in d["tests"].values():
            self.assertEqual(r["orders"], 60)
            self.assertEqual(r["phaseCount"], 120)
            self.assertLess(abs(r["net"] - r["simNet"]), 1.0)
            self.assertLess(abs(r["chance"] - r["simChance"]), 0.002)
            self.assertEqual(r["median"], 0.0)
            self.assertFalse(r["watch"])


if __name__ == "__main__":
    unittest.main()
