import unittest

import numpy as np
from bounds375 import exact_band
from study375 import chance, classify, passes, replay


def event(day, end, price=110, beyond=0):
    return (
        {"sub": day, "listing": end, "opening": price, "beyond": beyond},
        np.array([0]),
    )


class Reserve(unittest.TestCase):
    def test_before(self):
        self.assertEqual(classify(None, "2021-12-31", 2022, "3"), "previous")
        self.assertEqual(
            classify({"entry": "2022-01-04", "q": 3000}, "2022-01-04", 2022, "2"),
            "late",
        )

    def test_quantity(self):
        for q, v, result in [
            (0, "3", "empty"),
            (900, "4", "shares"),
            (1200, ".9999", "amount"),
            (1000, "1", "eligible"),
        ]:
            self.assertEqual(
                classify({"entry": "2022-01-04", "q": q}, "2022-01-05", 2022, v), result
            )

    def test_probability(self):
        self.assertAlmostEqual(chance(1), 10 / 1500)
        self.assertEqual(chance(0), 0)
        self.assertEqual(chance(1500), 1)

    def test_no_order(self):
        p, _n, _m = replay(2, [], 15, 2, 1)
        np.testing.assert_array_equal(p, [-20, -20])

    def test_same_day_no_reuse(self):
        p, n, m = replay(1, [event(1, 2), event(2, 4)], 15, 2, 1)
        self.assertEqual((n[0], m[0]), (1, 1))
        self.assertAlmostEqual(p[0], 73.35)

    def test_release(self):
        p, n, m = replay(1, [event(1, 2), event(3, 4)], 15, 2, 1)
        self.assertEqual((n[0], m[0]), (2, 0))
        self.assertAlmostEqual(p[0], 166.70)

    def test_loss_lock(self):
        p, n, m = replay(1, [event(1, 2, 99), event(3, 4)], 15, 2, 1)
        self.assertEqual((n[0], m[0]), (1, 1))
        self.assertAlmostEqual(p[0], -36.485)

    def test_carry(self):
        p, _, _ = replay(1, [event(1, 2, 110, 10)], 15, 2, 1)
        self.assertAlmostEqual(p[0], 73.35 - 200 / 365)

    def test_same_day_precedence(self):
        p, _n, _m = replay(1, [event(1, 8, 100), event(1, 4, 150)], 0, 2, 1)
        self.assertEqual(p[0], -25)

    def test_stress(self):
        p, _n, _m = replay(1, [event(1, 4, 120)], 65, 4, 0.9)
        self.assertAlmostEqual(p[0], 27.98)

    def test_bounds_one(self):
        row = {
            "slot": 1,
            "sub": "2021-01-03",
            "listing": "2021-02-01",
            "code": "a",
            "opening": "110",
            "beyond": "0",
        }
        result = exact_band([row])
        self.assertEqual(result["tail"], 0)
        self.assertAlmostEqual(result["reserve"]["net"][0], -20 + 93.35 / 150)
        self.assertAlmostEqual(result["reserve"]["loss"][1], 149 / 150)

    def test_bounds_tail(self):
        row = {
            "slot": 1,
            "sub": "2021-01-03",
            "listing": "2021-02-01",
            "code": "a",
            "opening": "110",
            "beyond": "0",
        }
        result = exact_band([row], depth=0)
        left, right = result["reserve"]["net"]
        self.assertLess(left, -20 + 93.35 / 150)
        self.assertGreater(right, -20 + 93.35 / 150)

    def test_median_matters(self):
        a = {"mean": 10, "median": -20}
        self.assertFalse(
            passes(
                {
                    "years": {2019: {"eligible": 100, "reserve": a}},
                    "overall": {"cost": a, "discount": a},
                }
            )
        )


if __name__ == "__main__":
    unittest.main()
