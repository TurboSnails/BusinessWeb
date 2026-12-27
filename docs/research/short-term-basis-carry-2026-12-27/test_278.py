import unittest

import numpy as np

from audit278 import sim
from intraday278 import inspect
from study278 import (
    CAP,
    changes,
    discount,
    fee,
    holm,
    margin,
    payoff,
    qty,
    stats,
    summarize,
)


class TestBasis(unittest.TestCase):
    def test_threshold(self):
        self.assertTrue(discount(4000, 3988))
        self.assertFalse(discount(4000, 3988.2))

    def test_shares(self):
        self.assertEqual(qty(4010, 300, 4.001), 300600)

    def test_income(self):
        self.assertEqual(
            changes(
                ["x", "y"],
                "E",
                100,
                {("E", "x"): 1, ("E", "y"): 0.2, ("E", "a"): 3},
                {("E", "x"): 2},
            ),
            (140, 200),
        )

    def test_commission(self):
        self.assertEqual(fee(3000, 300), 210)
        self.assertAlmostEqual(fee(3000.2, 300), 210.01)

    def test_neutral(self):
        v = payoff(990, 1000, 200, (1000, 1010), (1, 1.01), 200000, 200000, 0)
        self.assertAlmostEqual(v["net"], -v["ff"] - v["ef"])
        self.assertAlmostEqual(v["new"] - v["net"], 2 * v["ef"])
        self.assertAlmostEqual(v["carry"], 0)

    def test_dividend(self):
        v = payoff(990, 1000, 200, (1000, 1000), (1, 0.98), 200000, 200000, 4000)
        self.assertAlmostEqual(v["hold"], 0)
        self.assertEqual(v["carry"], 2000)

    def test_margin(self):
        a, b, c = margin([3500, 3900, 4000], 4000, 300)
        self.assertEqual(a, CAP - 150000 - 240 - 525000)
        self.assertEqual(b, -150240)
        self.assertEqual(c, -480)

    def test_blocks(self):
        arr = np.array([(-1) ** i * i for i in range(52)], float)
        f = stats(arr)
        p, t = sim(arr)
        self.assertEqual(f["p"], p)
        self.assertAlmostEqual(f["t"], t)

    def test_adjust(self):
        self.assertEqual(
            holm({"a": 0.003, "b": 0.007, "c": 0.009}),
            {"a": 0.003 * 3, "b": 0.014, "c": 0.014},
        )

    def test_empty(self):
        x = summarize([{"flagged": False} for _ in range(52)], "B")
        self.assertEqual(x["n"], 0)
        self.assertEqual(x["p"], 1)

    def test_missing(self):
        self.assertEqual(
            inspect("day", [], {"close": 100}, {}, [], 100)["status"], "absent"
        )
