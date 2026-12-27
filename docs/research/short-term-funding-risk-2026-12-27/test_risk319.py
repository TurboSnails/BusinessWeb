import json
import unittest
from datetime import timedelta

import numpy as np
import pandas as pd
from replay319 import clip, verify_stats
from risk319 import COINS, ROOT, inputs, orders, quantity, windows


class TestCarry(unittest.TestCase):
    def test_rounding(self):
        self.assertEqual(quantity(10000, 3, "XRP"), 1166)
        self.assertEqual(quantity(10000, 3, "BCH"), 1166.666)
        self.assertEqual(clip(30, 1, 99, 101), 0)
        self.assertEqual(clip(30, 1, 2100, 2099), 20)
        self.assertEqual(clip(20, 1000, 1.9, 2), 19)

    def test_threshold_and_no_lookahead(self):
        d, h, _c, _s = inputs("BCH")
        d.iloc[:2, d.columns.get_loc("f")] = [0.00036, 0.00036001]
        d["cash"] = 1.0
        d.loc[d.index[0], "cash"] = 100
        z = windows(d, h, 10)
        self.assertFalse(z.active.iloc[0])
        self.assertTrue(z.active.iloc[1])
        self.assertEqual(z.cash.iloc[0], 10)
        d.loc[d.index[10], "cash"] = 13
        z2 = windows(d, h, 10)
        self.assertEqual(z2.cash.iloc[0], 22)
        np.testing.assert_array_equal(z.active, z2.active)

    def test_coverage(self):
        for coin in COINS:
            d, h, cash, stats = inputs(coin)
            self.assertEqual(len(cash), 7398)
            self.assertEqual(len(h), 59184)
            self.assertEqual(d.perp17.isna().sum(), 1)
            self.assertFalse(d.perp18.isna().any())
            self.assertEqual(stats["missing"]["spot17"], ["2020-12-21"])

    def test_entry_and_exit_gap(self):
        d, h, cash, _ = inputs("BCH")
        z = windows(d, h, 10)
        z["active"] = False
        z.loc["2020-12-21", "active"] = True
        z.loc["2022-05-18":"2022-05-29", "active"] = True
        stats, b = orders(z, "BCH", "normal", h, cash)
        self.assertEqual(stats["missed"], 1)
        self.assertEqual(stats["delayed"], 1)
        self.assertEqual(list(b.date), ["2022-05-18", "2022-05-29"])

    def test_inference(self):
        for coin in COINS:
            verify_stats(coin)

    def test_account(self):
        o = pd.read_csv(ROOT / "orders.csv.gz")
        for _, df in o.groupby(["coin", "mode"]):
            self.assertTrue(
                (pd.to_datetime(df.date).diff().dropna() > timedelta(days=10)).all()
            )
            np.testing.assert_allclose(
                df.initial + df.funding + df.basis - df.fees, df.nav
            )
            np.testing.assert_allclose(df.initial.iloc[1:], df.nav.iloc[:-1])
            self.assertTrue((df.reserve <= df.timed + 1e-12).all())

    def test_one_percent(self):
        z = pd.read_csv(ROOT / "replay.csv")
        self.assertTrue(z.residual.eq(0).all())
        same = z[(z.filled == 1) & (z.lastBar == 0)]
        self.assertGreater(len(same), 0)
        np.testing.assert_allclose(same.pnl, same.full, atol=1e-8)
        self.assertTrue((z.lastBar > 0).any())
        self.assertTrue((z.filled < 1).any())

    def test_low_and_high(self):
        check = json.loads((ROOT / "audit.json").read_text())
        for coin in COINS:
            x = check[coin]
            self.assertAlmostEqual(x["troughValue"] / x["peakValue"] - 1, x["dd"])
            self.assertLess(x["dd"], x["minFromEntry"])
            self.assertAlmostEqual(x["recent"] - x["best"], x["drop"])


if __name__ == "__main__":
    unittest.main()
