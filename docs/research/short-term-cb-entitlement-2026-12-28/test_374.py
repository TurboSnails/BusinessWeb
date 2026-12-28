import unittest
from decimal import Decimal as D
from math import sqrt

import pandas as pd
from entitlement374 import build, describe, enough, gain, infer, passes
from terms374 import quoted


class Terms(unittest.TestCase):
    def test_threshold(self):
        self.assertFalse(enough("0.99999"))
        self.assertTrue(enough("1.0000"))

    def test_units(self):
        self.assertEqual(quoted("x", "每股0.001569手计算")[0], D("1.569"))
        self.assertEqual(quoted("x", "每股配售1.200元每股配售1.20元")[0], D("1.2"))

    def test_conflict(self):
        with self.assertRaises(AssertionError):
            quoted("x", "每股配售1元每股配售1.01元")

    def test_missing(self):
        with self.assertRaises(AssertionError):
            quoted("x", "每股分红3元")

    def test_exercise(self):
        self.assertAlmostEqual(gain(100, 365, True), -26.5)
        self.assertEqual(gain(1, 365, False), 0.0)

    def test_no_recovery(self):
        self.assertAlmostEqual(gain(0, 365, True), -1025.0)

    def test_stress(self):
        self.assertAlmostEqual(gain(120, 365, True, 65, 0.04), 147.2)

    def test_hac_with_empty_months(self):
        z = pd.DataFrame(
            {"month": ["2019-01", "2019-02", "2026-11"], "net": [10.0, 10.0, 40.0]}
        )
        a = infer(z)
        self.assertAlmostEqual(a["t"], 60 / sqrt(600 + 200 * 2 / 3))
        self.assertEqual(a["months"], 95)

    def test_zero_in_denominator(self):
        z = pd.DataFrame(
            {
                "month": ["2019-01"] * 2,
                "net": [0.0, 10.0],
                "exercise": [0, 1],
                "days": [30, 10],
                "opening": [90, 101],
                "discount": [0, -1],
                "cost": [0, 2],
            }
        )
        a = describe(z)
        self.assertEqual((a["avg"], a["unit"], a["under"], a["days"]), (5, 10, 0, 10))

    def test_gate(self):
        a = {"count": 201, "months": 50, "avg": 20, "cost": 10, "discount": 1}
        out = {
            "all": a,
            "period": {"early": a, "late": a},
            "market": {"SH": a, "SZ": a},
            "t": 3,
            "p": 0.05,
            "failed": 0,
            "trim": 1,
            "issuer": 1,
            "leaveYear": {"2022": 2},
        }
        self.assertTrue(passes(out))
        a["discount"] = 0
        self.assertFalse(passes(out))

    def test_dates(self):
        z = build().set_index("code")
        self.assertEqual(z.loc["113031", "days"], 38)
        self.assertEqual(z.loc["128090", "exercise"], 0)
        self.assertEqual(z.loc["118071", "perShare"], "3.737")
        self.assertEqual(z.loc["118032", "exercise"], 1)


if __name__ == "__main__":
    unittest.main()
