import unittest
from types import SimpleNamespace

import numpy as np
import pandas as pd

from cash294 import benchmark, classify, rank5, select, simulate


class TestExDividend(unittest.TestCase):
    def test_full_boundary(self):
        self.assertEqual(classify(10, 10, 9.7, 3)[:2], ("F", True))
        self.assertEqual(classify(10, 9.99, 9.7, 3)[0], "M")

    def test_exact_reference(self):
        self.assertEqual(classify(10, 9.7, 9.7, 3)[:2], ("W", True))
        self.assertEqual(classify(10, 9.71, 9.7, 3)[0], "M")

    def test_cent_allowed(self):
        self.assertIsNotNone(classify(10, 9.7, 9.71, 3))
        self.assertIsNone(classify(10, 9.7, 9.72, 3))

    def test_missing(self):
        for v in [0, -1, np.nan, 100]:
            self.assertIsNone(classify(10, 10, 9.7, v))

    def test_subgroups(self):
        z = pd.DataFrame({"state": list("FMWF"), "high": [True, True, False, False]})
        self.assertEqual(
            [len(select(z, k)) for k in ["A", "HA", "F", "M", "W", "HF", "HM", "HW"]],
            [4, 2, 2, 1, 1, 1, 1, 0],
        )

    def test_peer_exclusion(self):
        use = np.ones(11, bool)
        use[[0, 6]] = False
        y = benchmark(np.array([0] * 6 + [1] * 5), use, np.arange(11))
        self.assertEqual(y[0], 3.0)
        self.assertTrue(np.isnan(y[6]))

    def test_stable_ties(self):
        np.testing.assert_array_equal(rank5(np.ones(10)), np.repeat(np.arange(5), 2))

    def book(self, delay=0, no_sale=False):
        days = pd.bdate_range("2015-09-09", periods=12)
        a = np.ones((12, 1))
        m = SimpleNamespace(
            days=days,
            last=11,
            adv=a,
            codes=["600000"],
            buy=a > 0,
            o=10 * a,
            close_ff=10 * a,
            slip=a * 0,
            rb=np.full(12, 0.00026),
            rs=np.full(12, 0.00126),
            next_sell=np.arange(12)[:, None],
        )
        if no_sale:
            m.next_sell[6, 0] = 7
        return simulate(m, pd.DataFrame({"t": [0], "j": [0]}), 10 * a, 10 * a, delay)

    def test_account(self):
        r, f, _ = self.book()
        self.assertEqual(f.qty[0], 1800)
        self.assertAlmostEqual(r["profit"], -10 - 0.00102 * 18000)
        self.assertEqual((f.sell[0] - f.buy[0]).days, 7)

    def test_delayed_sale(self):
        self.assertEqual(
            self.book(no_sale=True)[1].sell[0], self.book(delay=1)[1].sell[0]
        )
