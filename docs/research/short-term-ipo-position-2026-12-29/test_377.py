import json
import unittest

import numpy as np
import pandas as pd
from study377 import (
    HERE,
    fee,
    gain,
    load,
    pnl,
    schedules,
    sizing,
    source,
    subscriptions,
    trade,
    width,
)


class Cases(unittest.TestCase):
    def test_threshold(self):
        self.assertEqual(
            [width(x, 8) for x in [19999999, 20000000, 29999999, 30000000]],
            [0, 2, 2, 3],
        )

    def test_caps(self):
        self.assertEqual(width(300000000, 50), 20)
        self.assertEqual(width(300000000, 4), 4)

    def test_round_lots(self):
        self.assertEqual(sizing(1001, 14000), (1051, 1300))
        self.assertEqual(sizing(69000, 70000)[1], 0)

    def test_budget(self):
        self.assertEqual(sizing(10000, 10500)[1], 0)
        self.assertEqual(sizing(10000, 10511)[1], 100)

    def test_fee(self):
        self.assertEqual(fee(4000), 7)
        self.assertAlmostEqual(fee(50000), 38)

    def test_tax(self):
        g, f, c, e = pnl(10000, 10000, 3, 0.001)
        self.assertEqual((g, f, e), (0, 30, 10))
        self.assertAlmostEqual(c, 600 / 365)

    def test_schedule(self):
        days = pd.Index(["2019-06-03", "2019-06-04", "2023-09-28"])
        self.assertEqual(list(schedules(days, 1, 1)), [1])
        self.assertEqual(list(schedules(days, 2, 1)), [])

    def test_no_future(self):
        r = source()[0][0]
        days = pd.Index(pd.date_range(end=r["sub"], periods=22).strftime("%Y-%m-%d"))
        v = np.zeros(22, dtype=np.int64)

        def size():
            return subscriptions(v, days, [r], {r["code"]: [[1], [1], [1]]}, 1, 0)[0][
                "width"
            ]

        v[20:] = 20000000
        self.assertEqual(size(), 0)
        v[0] = 20000000
        self.assertEqual(size(), 2)
        v[0] = 0
        v[19] = 20000000
        self.assertEqual(size(), 2)

    def test_offer(self):
        for r in source()[0]:
            self.assertAlmostEqual(gain(r, "op"), r["profit"])

    def test_halt(self):
        b = load("bars")
        d = pd.Index(sorted(b.date.unique()))
        t = d.get_loc("2019-12-30")
        v, trades = trade(
            b[b.code == "603799"], d, (t - d.get_loc("2019-06-03")) % 20, 1
        )
        order = next(o for o in trades if o["entry"] == "2019-12-30")
        self.assertEqual(order["exit"], "2020-01-02")
        self.assertEqual(v[t], v[t + 1])
        self.assertEqual(v[t + 2], 0)

    def test_consistency(self):
        results = json.loads((HERE / "results.json").read_text())
        for h in ("1", "5"):
            for key in ("all", "recent"):
                r = results[h][key]["summary"]
                self.assertAlmostEqual(r["net"], r["gross"] + r["flat"])
                self.assertLess(abs(r["exact"] - r["ipo"]), 0.01)
                self.assertLess(abs(r["zero"] - r["noWin"]), 0.004)
                self.assertLess(abs(r["net"] - r["sampleMean"]), 80)


if __name__ == "__main__":
    unittest.main()
