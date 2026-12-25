from hashlib import sha256
import unittest
from types import SimpleNamespace

import numpy as np
import pandas as pd

from verify190 import identify, summarize


def sample():
    # Only T falls in 2022. I rises exactly 3%, on 1.5x volume. W = 10.
    frame = pd.DataFrame(dict(date=pd.bdate_range(end="2022-01-03", periods=25),
                              code="600001", open=10., close=10., close_adj=10.,
                              low=9.9, high=10.4, volume=100., amount=1000., is_suspended=False))
    frame.loc[21:, ["close", "close_adj", "volume"]] = [
        [10.3, 10.3, 150], [10., 10., 90], [10.2, 10.2, 100], [10., 10., 80]]
    frame.loc[21, "amount"] = 1500.
    return frame


def signals(frame):
    return [rule for rule, pairs in identify(frame)[1].items() for _ in pairs]


class ReplayTest(unittest.TestCase):
    def test_four_disjoint_rules(self):
        for held in (True, False):
            for quiet in (True, False):
                f = sample()
                if not held:
                    f.loc[22, ["close", "close_adj"]] = 9.95
                if not quiet:
                    f.loc[24, "volume"] += 1
                self.assertEqual(signals(f), [("H" if held else "R") + ("Q" if quiet else "N")])
        f.loc[24, ["close", "close_adj"]] = 9.99
        self.assertEqual(signals(f), [])

    def test_gap_on_non_600_market_day(self):
        f = sample()
        f.loc[22, "code"] = "000001"
        self.assertEqual(signals(f), [])
        f = sample()
        f.loc[21, "is_suspended"] = True
        self.assertEqual(signals(f), [])

    def test_fixed_20_sessions(self):
        f = sample()
        f.loc[1:5, "is_suspended"] = True
        self.assertEqual(signals(f), ["HQ"])
        f.loc[6, "volume"] = 0
        self.assertEqual(signals(f), [])

    def test_low_uses_daily_factor_and_all_three_must_be_valid(self):
        f = sample()
        f.loc[22:, ["open", "close", "low"]] = [5.1, 5.1, 5.06]
        f.loc[22:, "close_adj"] = 10.2
        self.assertEqual(signals(f), [])
        f.loc[22, "low"] = 5.05
        self.assertEqual(signals(f), ["HQ"])
        f.loc[23, "low"] = 5.11
        self.assertEqual(signals(f), [])

    def test_price_and_volume_edges(self):
        f = sample()
        f.loc[21, "low"] = 10.02
        self.assertEqual(signals(f), [])
        f = sample()
        f.loc[24, "close_adj"] = 10.3 * (1 - 5e-11)
        self.assertEqual(signals(f), [])
        f = sample()
        f.loc[23, "volume"] = 80
        self.assertEqual(signals(f), ["HN"])

    def test_pool_sort_hash_and_means_include_unfilled(self):
        days = pd.bdate_range("2022-01-03", periods=2)
        codes = pd.Index(["600001", "600002", "600003"])

        def legs(t, j, plan):
            np.testing.assert_array_equal(t, [0, 0, 1])
            np.testing.assert_array_equal(j, [0, 2, 1])
            np.testing.assert_array_equal(plan, [6, 6, 7])
            return np.array([0, .02, .01]), np.array([0, .017, .007]), None, np.array([1, 0, 0])

        market = SimpleNamespace(days=days, codes=codes, legs=legs,
                                 pool=np.array([[True, False, True], [True, True, True]]))
        pairs = [(days[1], codes[1])] + [(days[0], c) for c in reversed(codes)]
        result = summarize(market, {"HQ": pairs})["HQ"]
        rows = b"2022-01-03,600001\n2022-01-03,600003\n2022-01-04,600002\n"
        self.assertEqual(result["sha256"], sha256(rows).hexdigest())
        self.assertEqual(result["n"], 3)
        self.assertAlmostEqual(result["gross"], .01)
        self.assertAlmostEqual(result["net"], .008)
