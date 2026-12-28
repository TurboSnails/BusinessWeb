import unittest

import numpy as np
import pandas as pd
from overnight373 import (
    BUY,
    INITIAL,
    SELL,
    account,
    bp,
    holm,
    order,
    passes,
    quotes,
    summarize,
)


class TestOrders(unittest.TestCase):
    def test_price_floor(self):
        self.assertEqual(order(10001, 9900), (9900, False))
        self.assertEqual(order(10001, 9899), (9900, True))

    def test_restored_cents(self):
        self.assertEqual(quotes(np.array([48.5549999]), np.array([2]))[0], 9711)

    def test_subcent_guard(self):
        with self.assertRaises(AssertionError):
            quotes(np.array([3.125]), np.ones(1))

    def test_ex_cash(self):
        self.assertAlmostEqual(bp(10000, 9900, 1000000, 0), 0)
        self.assertAlmostEqual(
            bp(10000, 9900, 1000000, 5),
            10000 * (99 * (1 - 0.0005) + 1 - 100.05) / 100.05,
        )

    def run_book(self, hit, div=0):
        n = len(hit)
        dates = pd.bdate_range("2025-01-02", periods=n + 80)
        return account(
            dates, [10000] * n, [9800] * n, [9900] * n, hit, [10100] * n, [div] * n
        )

    def test_price_improvement(self):
        rows, a = self.run_book([True])
        q = INITIAL // (9900 * BUY)
        self.assertEqual(rows[0][2], q)
        self.assertEqual(rows[0][3], INITIAL - q * 9800 * BUY)
        self.assertEqual(a["end"], (INITIAL + q * (10100 * SELL - 9800 * BUY)) / 1e6)

    def test_settlement(self):
        rows, _ = self.run_book([True, False, False, False, True])
        self.assertEqual(rows[1][0], rows[0][3])
        self.assertEqual(rows[3][0], rows[0][3])
        self.assertEqual(rows[4][0], rows[0][6])

    def test_receivable(self):
        rows, a = self.run_book([True] + [False] * 50, 1000000)
        self.assertEqual(rows[4][4], rows[0][2] * 1000000)
        self.assertEqual(rows[-1][4], 0)
        self.assertEqual(a["end"], rows[0][6] / 1e6)

    def test_empty_account(self):
        _, a = self.run_book([False] * 3)
        self.assertEqual((a["trades"], a["drawdown"], a["end"]), (0, 0.0, 100000.0))

    def test_adjustment(self):
        np.testing.assert_allclose(
            holm([0.2, 0.01, 0.02, 0.99]), [0.4, 0.04, 0.06, 0.99]
        )

    def test_omission(self):
        x = np.array([1, 20, 3])
        p = summarize(
            np.array([True, True, False]), x, {"net": x}, np.array([True, False, True])
        )
        self.assertEqual((p["n"], p["net"], p["base"]), (1, 1.0, 3.0))

    def test_all_gates(self):
        p = {"n": 100, "net": 14, "base": 3, "double": 4, "atLimit": 5}
        s = {
            "periods": {"full": p, "early": p, "late": p},
            "diff": 11,
            "t": 3,
            "holm": 0.05,
            "account": {"end": 105000},
        }
        self.assertTrue(passes(s))
        p["atLimit"] = 2
        self.assertFalse(passes(s))


if __name__ == "__main__":
    unittest.main()
