import unittest

import pandas as pd
from delivery367 import book, compare, holm, infer, net
from panel367 import shape


class Tests(unittest.TestCase):
    def test_p0(self):
        _, q, _, _ = shape(
            pd.Series([10] * 3), pd.Series([10, 9, 11]), pd.Series([120, 100, 110])
        )
        self.assertTrue(q.iloc[-1])

    def test_equal_not_expansion(self):
        p, q, _, _ = shape(
            pd.Series([10] * 3), pd.Series([10, 9, 11]), pd.Series([120, 100, 100])
        )
        self.assertTrue(p.iloc[-1])
        self.assertFalse(q.iloc[-1])

    def test_doji(self):
        p, q, _, _ = shape(
            pd.Series([10] * 3), pd.Series([10, 10, 11]), pd.Series([120, 100, 110])
        )
        self.assertFalse(p.iloc[-1] or q.iloc[-1])

    def test_p2_ratio(self):
        op = pd.Series([10] * 11)
        cl = pd.Series([10] + [9, 11] * 5)
        for size, answer in [(130, True), (129, False)]:
            _, _, p, q = shape(op, cl, pd.Series([130] + [100, size] * 5))
            self.assertTrue(p.iloc[-1])
            self.assertEqual(q.iloc[-1], answer)

    def test_need_both_sides(self):
        _, _, p, _ = shape(
            pd.Series([10] * 11), pd.Series([9, 9, 9] + [11] * 8), pd.Series([130] * 11)
        )
        self.assertFalse(p.iloc[-1])

    def test_no_fill(self):
        self.assertEqual(net(pd.Series([0]), pd.Series([False])).iat[0], 0)

    def test_fee(self):
        self.assertAlmostEqual(
            net(pd.Series([0]), pd.Series([True])).iat[0], -3000 / 10015
        )

    def test_pair_filters(self):
        f = pd.DataFrame(
            {
                "i": [1] * 7,
                "third": 0,
                "q0": [True] * 4 + [False] * 3,
                "p0": True,
                "strong": [True] + [False] * 6,
            }
        )
        for col in [
            "gross",
            "net",
            "high",
            "share",
            "lateGross",
            "lastGross",
            "edgeGross",
        ]:
            f[col] = range(7)
        self.assertEqual(len(compare(f, "P0")[1]), 4)
        self.assertEqual(compare(f, "P0+")[1].b_gross.iloc[0], 2)
        f.loc[3, "third"] = 1
        self.assertTrue(compare(f, "P0+")[1].empty)

    def test_drawdown(self):
        self.assertAlmostEqual(book(pd.Series([10, -20]))["dd"], -20)

    def test_constant(self):
        self.assertEqual(infer(pd.Series([0.0] * 20), 25, 1), (None, 1.0))

    def test_holm(self):
        a = {i: {"p": v} for i, v in enumerate([0.7, 0.01, 0.011, 0.03])}
        holm(a)
        self.assertEqual([r["holm"] for r in a.values()], [0.7, 0.04, 0.04, 0.06])


if __name__ == "__main__":
    unittest.main()
