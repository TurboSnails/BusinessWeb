import unittest
from datetime import date

import pandas as pd
import run


def bars(shift=0):
    day = date(2024, 3, 10)
    start = run.seconds(day, 17, 5)
    end = run.seconds(date(2024, 3, 11), 17, 5)
    index = [
        run.seconds(date(2024, 3, 8), 15, 55),
        start - 600,
        start,
        start + 300,
        end + shift,
        end + 300 + shift,
    ]
    return pd.DataFrame(
        {
            "op": [100, 98, 98.5, 99, 99.5, 100],
            "hi": [100, 98, 100, 99, 101, 102],
            "lo": [99, 97, 97, 98, 98, 99],
            "close": [100, 97.99, 98, 99, 99, 100],
            "vol": [100] * 6,
        },
        index=index,
    )


class Checks(unittest.TestCase):
    def test_dst(self):
        for month, day, expected in [(3, 10, 48), (11, 3, 50)]:
            elapsed = run.seconds(date(2024, month, day), 16, 55) - run.seconds(
                date(2024, month, day - 2), 15, 55
            )
            self.assertEqual(elapsed, 3600 * expected)

    def test_exact_threshold(self):
        d = bars()
        d.loc[d.index[1], "close"] = 98.0
        rows, calendar = run.simulate(d)
        self.assertEqual(len(rows[0]), 0)
        self.assertEqual(calendar["available"], 1)

    def test_prices(self):
        (base, cost, late), _ = run.simulate(bars())
        self.assertAlmostEqual(
            base.iloc[0].net_ret, 99.5 * 0.9995 * 0.996 / (98.5 * 1.0005 * 1.004) - 1
        )
        self.assertAlmostEqual(
            cost.iloc[0].net_ret, 99.5 * 0.999 * 0.992 / (98.5 * 1.001 * 1.008) - 1
        )
        self.assertAlmostEqual(late.iloc[0].gross, 100 / 99 - 1)
        self.assertTrue(base.iloc[0].hit)
        self.assertTrue(late.iloc[0].hit)  # 17:05 高点仍在延迟账户的持有期内

    def test_missing(self):
        d = bars()
        tables, _ = run.simulate(d.drop(d.index[2]))
        self.assertEqual(tables[0].iloc[0].net_ret, 0)
        self.assertEqual(tables[0].iloc[0].missing, "entry")

    def test_exit_late(self):
        self.assertGreater(run.simulate(bars(3600))[0][0].iloc[0].net_ret, -1)
        self.assertEqual(run.simulate(bars(3900))[0][0].iloc[0].net_ret, -1)

    def test_hit_but_lose(self):
        d = bars()
        d.loc[d.index[4], "op"] = 97
        s = run.summarize(run.simulate(d)[0][0])
        self.assertEqual(s["recoveredLoss"], 1)
        self.assertLess(s["ending"], 1000)

    def test_rebound_after_sale(self):
        d = bars()
        d.loc[d.index[2], "hi"] = 99
        self.assertFalse(run.simulate(d)[0][0].iloc[0].hit)


if __name__ == "__main__":
    unittest.main()
