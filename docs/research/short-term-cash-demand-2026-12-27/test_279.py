import unittest

import numpy as np

from audit279 import verify_stats
from source279 import daily
from study279 import (
    account,
    calc,
    calendar,
    holm,
    metric,
    orders,
    ranking,
    returns,
    stats,
)


class Tests(unittest.TestCase):
    def test_lockbox(self):
        lines = [
            b"Average Value Weighted Returns -- Daily",
            b"20231031" + b",0.02" * 10,
            b"20231101,not-a-return",
        ]
        self.assertEqual(list(daily(lines)), [("20231031", [2] * 10)])

    def test_skip(self):
        sample = np.array([[1, 1], [1, 2], [1, 0.5]])
        np.testing.assert_equal(
            ranking({"wealth": sample}, [0, 1, 2], "M", False), [1, 2]
        )

    def test_high(self):
        s = np.full((253, 2), 1.0)
        s[0, 0] = 4
        s[1, 1] = 2
        np.testing.assert_equal(
            ranking({"highBase": s}, [0, 1, 252], "H", False), [1, 0.5]
        )

    def test_sort(self):
        s = [1, 1, 1, 2]
        self.assertEqual(orders(s, "low").tolist(), [0, 1])
        self.assertEqual(orders(s, "omit").tolist(), [2, 3])

    def test_fee(self):
        self.assertAlmostEqual(returns((0.9, 0.1), 0.001), 10000 * (0.9991 / 1.001 - 1))

    def test_payout_split(self):
        b = {
            "close": np.array([[100.0], [49.0]]),
            "shares": np.array([[1.0], [2.0]]),
            "cashCum": np.array([[1.0], [3.0]]),
        }
        q = calc(b, 0, 1, "base")
        self.assertAlmostEqual(returns(q, 0)[0], 0)

    def test_differences(self):
        v = np.array([1.02, 1.04])
        x = metric((v, v * 0), (v, v * 0), [0], 0)
        self.assertAlmostEqual(x[1], -100)
        self.assertAlmostEqual(x[2], 0)

    def test_cash_not_reused(self):
        book = {
            "close": np.array([[10.0], [9.0], [10.0], [10.0]]),
            "shares": np.ones((4, 1)),
            "volume": np.full((4, 1), 1e7),
            "pay": {1: [[0, 1, "2010-01-05"]]},
        }
        _, ledger = account(
            ["2010-01-0" + d for d in "1234"],
            book,
            [{"start": i, "end": i + 1, "month": str(i), "ids": [0]} for i in [0, 2]],
        )
        self.assertLess(ledger["orders"][1][-1], 91000)

    def test_holiday(self):
        from study279 import data

        ds, _b, _ = data()
        c = calendar(ds)
        m = next(r for r in c if r[0] == "2012-10")
        self.assertEqual(
            [ds[i] for i in m[2][1:]], ["2012-10-17", "2012-10-25", "2012-11-02"]
        )

    def test_inference(self):
        x = np.random.default_rng(9).normal(size=(38, 2))
        verify_stats([{"base": [0, *r]} for r in x], stats(x))

    def test_holm(self):
        self.assertEqual(
            holm({"a": 0.02, "b": 0.018, "c": 0.015}), dict.fromkeys("abc", 0.045)
        )
