import json
import unittest

import clock265 as c
import numpy as np
import pandas as pd
from check265 import money


class Rates(unittest.TestCase):
    def test_span(self):
        days = ["2026-12-17", "2026-12-18", "2026-12-21", "2026-12-22"]
        self.assertEqual(c.settle(days, 0), ("2026-12-18", "2026-12-21", 3))
        self.assertEqual(c.settle(days, 1)[2], 1)
        self.assertEqual(c.settle(["2020-01-22", "2020-01-23", "2020-02-03"], 0)[2], 11)

    def test_rounding(self):
        self.assertEqual(c.interest(1500, 1), 311)
        self.assertEqual(c.interest(1500, 3), 1133)
        self.assertEqual(c.interest(0, 3), -100)
        for amount in [0, 1000, 100000, 1873000]:
            for v in [5, 10, 55, 1000, 1005, 4000, 27495]:
                for span in [1, 2, 3, 11]:
                    self.assertEqual(
                        c.interest(v, span, amount),
                        money(c.Decimal(v) / 1000, span, amount),
                    )

    def test_bps(self):
        self.assertAlmostEqual(c.bp([10000], [365]), 10)
        self.assertAlmostEqual(c.bp([-1, 101], [1, 2]), 0.365 * 100 / 3)

    def test_same_fills(self):
        z = pd.DataFrame(
            {
                "span": [1, 2],
                "H13": [1500, 1600],
                "S13": [1520, 1580],
                "H13_bad": [1470, 1500],
                "S13_bad": [1500, 1490],
                "X13": ["S13", "H13"],
            }
        )
        np.testing.assert_array_equal(c.quote(z, "X13"), [1520, 1600])
        np.testing.assert_array_equal(c.legs(z, "X13", "S13", "shock")[0], [1520, 1550])
        np.testing.assert_array_equal(c.legs(z, "X13", "S13", "_bad")[0], [1520, 1500])

    def test_bars(self):
        row = [
            ["2025-01-02 " + t + ":00", "2", "1.9", "2.25", "1.8", "123"]
            for t in ["10:30", "11:30", "14:00", "15:00", "16:00"]
        ]
        self.assertFalse(c.bars({"rows": row[:-1]}, 60))
        self.assertEqual(len(c.bars({"rows": row}, 60)), 1)
        with self.assertRaises(AssertionError):
            c.bars({"rows": row + row[:1]}, 60)
        row[-1][3] = "1.1"
        self.assertFalse(c.bars({"rows": row}, 60))

    def test_correction(self):
        self.assertEqual(
            c.correction({"A": 0.001, "B": 0.02, "C": 0.03}),
            {"A": 0.003, "B": 0.04, "C": 0.04},
        )

    def test_bootstrap(self):
        r = c.inference(np.full(107, 30), np.full(107, 3), 999)
        np.testing.assert_allclose(r["ci"], [3.65, 3.65])
        self.assertEqual(r["p"], 0.001)

    def test_choice(self):
        z = pd.read_csv(c.HERE / "panel.csv.gz")
        for t, signal in [("13", "1130"), ("15", "1400")]:
            self.assertTrue(
                (
                    z["X" + t]
                    == np.where(z["H" + signal] >= z["S" + signal], "H" + t, "S" + t)
                ).all()
            )
        self.assertTrue((z.H15_d30.dropna() == z.loc[z.H15_d30.notna(), "H15"]).all())

    def test_watch(self):
        d = json.loads((c.HERE / "results.json").read_text())
        self.assertEqual(
            [k for k, r in d["tests"].items() if r["watch"]],
            ["H10", "H13", "H14", "S10", "S13", "S14"],
        )
        for k, refs in c.RULES.items():
            for ref in refs:
                v = d["tests"][k][ref]
                self.assertEqual(v["n"], v["win"] + v["loss"] + v["flat"])
                self.assertAlmostEqual(
                    v["gain"], d["strategies"][k]["gain"] - d["strategies"][ref]["gain"]
                )


if __name__ == "__main__":
    unittest.main()
