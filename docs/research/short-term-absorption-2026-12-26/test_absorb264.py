import unittest
from types import SimpleNamespace

import absorb264 as a
import numpy as np
import pandas as pd


class Logic(unittest.TestCase):
    def test_boundary(self):
        f = np.array([-0.101, -0.10, 0.10, 0.11, 0.09, -0.09, 0])
        np.testing.assert_array_equal(
            a.label(f, np.array([True, False, True, False, True, False, True])),
            ["S+", "S-", "B+", "B-", "", "", ""],
        )

    def test_sources(self):
        g = pd.DataFrame(
            {
                "hold": 100.0,
                "prev": 90.0,
                "live": True,
                "live0": True,
                "volume": 100.0,
                "ref_close": 10.0,
                "close0": 10.0,
                "repair": 10.0,
            },
            index=range(7),
        )
        g.loc[1, "repair"] = 11
        g.loc[2, "ref_close"] = 10.01
        g.loc[3, "volume"] = 9
        g.loc[4, "live0"] = False
        g.loc[5, "prev"] = np.nan
        g.loc[6, "repair"] = 9.5
        self.assertEqual(
            a.masks(g).verified.tolist(),
            [True, False, False, False, False, False, True],
        )

    def test_industry_ex_self(self):
        r = np.r_[1.0, np.zeros(10), np.ones(10)]
        groups = np.r_[np.zeros(11, int), np.ones(10, int)]
        x = a.strength(r, groups)
        self.assertEqual(x[0], 0)
        self.assertEqual(x[5], 0.1)
        self.assertTrue(np.isnan(x[-1]))

    def test_exclude_events(self):
        r = np.arange(11.0)
        groups = np.zeros(11, int)
        q = np.array([0])
        self.assertEqual(a.benchmark(r, groups, r > 0, q)[0], 5.5)
        self.assertTrue(np.isnan(a.benchmark(r, groups, r > 1, q)[0]))

    def test_tied_peer_ranks_and_missing(self):
        g = pd.DataFrame(
            {
                "j": np.arange(9)[::-1],
                "rule": ["S+", "B-"] + [""] * 7,
                "strong": [True, False] + [True] * 6 + [False],
                "cap": 1.0,
                "trend": 0.0,
                "ret": 0.0,
                "turn": 1.0,
            }
        )
        row, idx = a.peer_ids(g)
        self.assertEqual(list(row), [0, 1])
        self.assertEqual(idx[0].tolist(), [7, 6, 5, 4, 3])
        self.assertEqual(idx[1].tolist(), [-1] * 5)

    def test_spaced(self):
        g = pd.DataFrame({"code": ["a", "b", "a", "a", "a"], "t": [1, 2, 6, 7, 12]})
        self.assertEqual(a.spaced(g).t.tolist(), [1, 2, 7])

    def test_cash(self):
        days = pd.bdate_range(a.START, periods=16)
        mat = np.ones((16, 2))
        m = SimpleNamespace(
            days=days,
            last=15,
            codes=["000001", "000002"],
            buy=mat.astype(bool),
            o=mat * 10,
            slip=mat * 0,
            rb=mat[:, 0] * 0.00025,
            rs=mat[:, 0] * 0.00125,
            close_ff=mat * 10,
            next_sell=np.tile(np.arange(16)[:, None], (1, 2)),
        )
        m.next_sell[7, 0] = 8
        m.o[8, 0] = 11
        g = pd.DataFrame(
            {
                "t": [0, 0, 1],
                "j": [0, 1, 0],
                "adv": 1,
                "code": ["000001", "000002", "000001"],
            }
        )
        ref = {
            (2, 0): {"ref_close": 10, "open": 10},
            (2, 1): {"ref_close": 10, "open": 10.51},
            (3, 0): {"ref_close": 10, "open": 10},
        }
        o, d, r = a.account(m, g, ref)
        self.assertEqual(o.reason.tolist(), ["bought", "limit", "held"])
        self.assertEqual(o.iloc[0].buy, days[2])
        self.assertEqual(o.iloc[0].sell, days[8])
        self.assertEqual(r["delayed"], 1)
        self.assertEqual(r["open"], 0)
        self.assertAlmostEqual(r["profit"], 1800 - 5 - 19.8 - 5)
        self.assertAlmostEqual(d.cash.iloc[2], 1e6 - 18005)


if __name__ == "__main__":
    unittest.main()
