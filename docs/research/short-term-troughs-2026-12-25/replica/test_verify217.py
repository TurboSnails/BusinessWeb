import hashlib
from types import SimpleNamespace
import unittest
from unittest.mock import Mock, patch

import numpy as np
import pandas as pd

from verify217 import classify, raw_volume, summarize


class TestReplica(unittest.TestCase):
    def setUp(self):
        self.p = np.full(36, 95.)
        self.p[:20] = 100.
        self.p[[22, 27, 34]] = 92.
        self.v = np.full(36, 10.)
        self.v[[21, 26, 33]] = [30, 20, 10]

    def test_volume_sequence_and_fallback(self):
        self.assertEqual(classify(self.p, self.v), "3Q")
        self.v[21] = 20
        self.assertEqual(classify(self.p, self.v), "3N")
        self.p[22] = 93.
        self.assertEqual(classify(self.p, self.v), "2Q")
        self.v[33] = 20
        self.assertEqual(classify(self.p, self.v), "2N")

    def test_latest_equal_minimum(self):
        self.p[[24, 30]] = 92.
        self.assertEqual(classify(self.p, self.v), "3N")
        self.p[29] = 92.
        self.p[31:34] = 93.
        self.assertIsNone(classify(self.p, self.v))

    def test_gap_and_rebound(self):
        self.p[24:27] = [92., 93., 93.]
        self.v[23] = 30
        self.assertEqual(classify(self.p, self.v), "2Q")
        self.p[25] = 93.84
        self.assertEqual(classify(self.p, self.v), "3Q")
        self.p[26:28] = [92., 93.]
        self.assertEqual(classify(self.p, self.v), "2Q")
        self.p[28:34] = 93.
        self.assertIsNone(classify(self.p, self.v))

    def test_full_span_and_confirmation(self):
        self.v[0] = np.nan
        self.assertIsNone(classify(self.p, self.v))
        self.v[0] = 10
        self.p[35] = 92 * (1 + 5e-11)
        self.assertIsNone(classify(self.p, self.v))
        self.p[35] = 92 * (1 + 2e-10)
        self.assertEqual(classify(self.p, self.v), "3Q")
        self.p[15] = 0
        self.assertIsNone(classify(self.p, self.v))

    @patch("verify217.pd.read_parquet")
    def test_filter_and_invalid_prints(self, read):
        days = pd.date_range("2022-04-01", periods=6)
        read.return_value = pd.DataFrame(dict(
            date=days[:5], code="600001", volume=[1, 2, 3, 0, 5],
            open=[0, 1, 1, 1, 1], close=[1, 0, 1, 1, 1],
            is_suspended=[False, False, True, False, False]))
        v = raw_volume("mock", days, ["600001"])
        self.assertIn(("date", "<", pd.Timestamp("2023-11-01")), read.call_args.kwargs["filters"])
        np.testing.assert_equal(v[:, 0], [np.nan] * 4 + [5., np.nan])

    def test_order_hash_and_no_fill(self):
        m = SimpleNamespace(days=pd.date_range("2022-01-04", periods=2),
                            codes=["600001", "600002"],
                            legs=Mock(return_value=(np.array([.03, 0, .03]),
                                                    np.array([.02, 0, .02]),
                                                    None, np.array([0, 1, 0]))))
        result = summarize(m, [(1, 0), (0, 1), (0, 0)])
        expected = b"2022-01-04,600001\n2022-01-04,600002\n2022-01-05,600001\n"
        self.assertEqual(result["sha256"], hashlib.sha256(expected).hexdigest())
        self.assertEqual(result["n"], 3)
        self.assertAlmostEqual(result["gross"], .02)
        self.assertAlmostEqual(result["net"], .04 / 3)
        np.testing.assert_equal(m.legs.call_args.args[2], [6, 6, 7])


if __name__ == "__main__":
    unittest.main()
