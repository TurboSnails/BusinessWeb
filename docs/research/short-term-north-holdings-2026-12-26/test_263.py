import unittest

import hold263 as h
import numpy as np
import pandas as pd


class Logic(unittest.TestCase):
    @staticmethod
    def tape():
        return pd.DataFrame(
            {"hold": np.arange(36.0), "vol": np.tile([100.0, 200.0], 18), "clean": True}
        )

    def test_stock_stride(self):
        q = h.endpoints(self.tape(), 2)
        self.assertEqual(q.at[20, "past"], 20)
        self.assertEqual(q.at[21, "future"], 10)
        self.assertEqual(q.at[21, "share5"], 0.01)
        self.assertTrue(q.past.iloc[:20].isna().all())
        self.assertTrue(q.future.iloc[-10:].isna().all())

    def test_no_imputation(self):
        q = self.tape()
        q.at[0, "hold"] = np.nan
        q.at[3, "hold"] = np.nan
        q.at[31, "hold"] = np.nan
        q = h.endpoints(q, 2)
        self.assertTrue(np.isnan(q.at[20, "up"]))
        self.assertEqual(q.at[21, "up"], 1)
        self.assertTrue(np.isnan(q.at[21, "later"]))

    def test_corporate_action(self):
        q = self.tape()
        q.at[4, "clean"] = False
        q.at[29, "clean"] = False
        q = h.endpoints(q, 2)
        self.assertTrue(np.isnan(q.at[20, "up"]))
        self.assertEqual(q.at[21, "up"], 1)
        self.assertEqual(q.at[20, "later"], 1)
        self.assertTrue(np.isnan(q.at[21, "later"]))

    def test_flat(self):
        q = self.tape()
        q.at[20, "hold"] = 0
        q = h.endpoints(q, 2)
        self.assertEqual((q.at[20, "flat"], q.at[20, "up"]), (1, 0))

    @staticmethod
    def rows():
        z = pd.DataFrame(
            {
                "code": "600001",
                "year": 2020,
                "candle": 1,
                "change": 1,
                "day": pd.date_range("2020-01-01", periods=9),
                "t": [0, 1, 2, 3, 4, 5, 6, 14, 15],
                "hit": [True] + [False] * 6 + [True] * 2,
                "ret": 0.01,
                "trend": 0.01,
                "past": [1] * 7 + [-1, -1],
            }
        )
        for name in h.MEAS:
            z[name] = 1.0
        return z

    def test_id_and_ties(self):
        z = self.rows()
        links, ex = h.match(z)
        self.assertEqual(ex, [0, 8])
        self.assertEqual(links[0].tolist(), [0, 1, 2, 3, 4, 5])
        self.assertEqual(h.spaced(h.pairs(z, links)).row_id.tolist(), [0, 8])

    def test_controls(self):
        for key, val in [
            ("code", "600002"),
            ("year", 2019),
            ("candle", 0),
            ("change", -1),
            ("ret", 0.02001),
            ("trend", 0.04001),
        ]:
            z = self.rows()
            z.loc[[1, 2], key] = val
            self.assertEqual(len(h.match(z)[0]), 0)

    def test_radius(self):
        z = self.rows()
        z.loc[1, ["ret", "trend"]] = [0.02, 0.04]
        z.loc[2, "ret"] = 0.03
        self.assertEqual(h.match(z)[0][0].tolist(), [0, 3, 4, 5, 6, 1])

    def test_forward_missing(self):
        z = self.rows()
        z.at[4, "later"] = np.nan
        result = h.pairs(z, h.match(z)[0])
        self.assertTrue(result.diff_later.isna().all())
        self.assertTrue(result.diff_net.eq(0).all())
        z.at[4, "later"] = 0.0
        self.assertAlmostEqual(h.pairs(z, h.match(z)[0]).diff_later.iloc[0], 0.2)

    def test_bootstrap(self):
        z = self.rows()
        z.loc[z.hit, "up"] = 0.0
        self.assertEqual(h.bootstrap(h.pairs(z, h.match(z)[0]))["up"], [-1, -1])

    def test_bound(self):
        lo, hi = h.bounds(*map(np.array, [[10000.0], [8000.0], [9.0], [10.0]]))
        self.assertLess(lo[0], 200.0)
        self.assertGreater(hi[0], 200.0)


if __name__ == "__main__":
    unittest.main()
