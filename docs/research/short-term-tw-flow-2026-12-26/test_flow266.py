import unittest

import numpy as np
import pandas as pd
from flow266 import estimate, holm, match, shape, trades, weights
from source266 import external, stock


class Cases(unittest.TestCase):
    def test_volume(self):
        o = np.array([1] * 11)
        c = np.array([1] + [2, 0] * 5)
        v = np.array([10] + [13, 10] * 5)
        self.assertTrue(shape(o, c, v)[1])
        v[-2] = 12
        self.assertFalse(shape(o, c, v)[1])
        self.assertFalse(shape(o, np.ones(11), v)[0])

    def test_strict_volume(self):
        o = np.ones(11)
        c = np.array([1] + [2, 0] * 3 + [1] * 4)
        v = np.array([13, 13, 10, 13, 10, 13, 10, 3, 4, 5, 6])
        self.assertTrue(shape(o, c, v)[1])
        v[2:4] = 13
        self.assertFalse(shape(o, c, v)[1])

    def test_codes(self):
        self.assertTrue(stock("2330"))
        self.assertFalse(stock("0050"))
        self.assertFalse(stock("2881A"))

    def test_bookkeeping(self):
        r = {
            "date": "a",
            "type": "twse",
            "stock_id": "1234",
            "dealer_net_total": 0,
            "total_net": 1,
        }
        for k in ["trust", "foreign_main", "dealer_self", "dealer_hedge"]:
            for side in ["buy", "sell", "net"]:
                r[k + "_" + side] = 0
        with self.assertRaises(AssertionError):
            external({"data": [r]}, "a", "institutional")

    def setUp(self):
        self.a = {
            k: np.full((10, 1), 100.0 if k in ("o", "c") else 0.0)
            for k in ("o", "c", "pre", "base", "ref")
        }

    def test_block(self):
        self.a["o"][1] = 109
        r = trades(self.a, 0, [0], 1)
        self.assertTrue(r["skip"][0])
        self.assertEqual(r["net"][0], 0)
        self.assertFalse(r["loss"][0])

    def test_extend_and_fail(self):
        self.a["o"][6] = 91
        self.assertEqual(trades(self.a, 0, [0], 1)["exit"][0], 7)
        self.a["o"][7:] = np.nan
        self.assertEqual(trades(self.a, 0, [0], 1)["net"][0], -100)

    def test_ex(self):
        self.a["pre"][1:3] = 100
        self.a["ref"][1:3] = 90
        self.a["base"][1:3] = 90
        self.a["o"][1] = 90
        self.a["o"][6] = 81
        self.a["c"][5] = 81
        r = trades(self.a, 0, [0], 1)
        self.assertAlmostEqual(r["gross"][0], 0)
        self.assertLess(r["stress"][0], r["net"][0])

    def test_pairing(self):
        f = pd.DataFrame(
            {
                "t": [1, 1, 1, 2, 1],
                "r1": [0, 2, -2, 0, 0],
                "r10": [1, 5, -3, 1, 1],
                "amount": [1, 3, 3, 1, 1],
                "sign": [1, 1, 1, 1, -1],
                "code": [0, 2, 1, 4, 5],
            }
        )
        np.testing.assert_equal(match(f[:1], f[1:]), [[0, 2]])
        self.assertEqual(match(f[:1], f[3:]).size, 0)

    def test_calendar(self):
        w = weights(76)
        self.assertTrue(np.all(w.sum(1) == 76))
        v = np.arange(76, dtype=float)
        v[0] = np.nan
        self.assertAlmostEqual(estimate(v, w)["diff"], 38)
        self.assertEqual(
            holm({"a": 0.01, "b": 0.012, "c": 0.7}), {"a": 0.03, "b": 0.03, "c": 0.7}
        )


if __name__ == "__main__":
    unittest.main()
