"""Execution boundaries, capital and gate checks for L-368."""

import unittest

import pandas as pd
from pressure368 import HERE, judge, limits, match, profit, stats


def prices(o, h, low, c=10000):
    return pd.DataFrame([{"prev": 10000, "open": o, "high": h, "low": low, "close": c}])


def fill(frame, buy=True, touch=False):
    _, price, early, hit = match(frame, buy, touch)
    return (int(price[0]) if hit[0] else None, bool(early[0]))


class TestPressure(unittest.TestCase):
    def test_tick(self):
        self.assertEqual((limits(10000, True), limits(10000, False)), (9850, 10150))
        self.assertEqual((limits(10001, True), limits(10001, False)), (9850, 10155))

    def test_open(self):
        self.assertEqual(fill(prices(9700, 10000, 9650)), (9700, True))
        self.assertEqual(fill(prices(10300, 10400, 9970), False), (10300, True))

    def test_later(self):
        self.assertEqual(fill(prices(9850, 10000, 9800)), (9850, False))
        self.assertEqual(fill(prices(10000, 10200, 9890), False), (10150, False))

    def test_touch(self):
        f = prices(10000, 10150, 9850)
        for buy, limit in [(True, 9850), (False, 10150)]:
            self.assertEqual(fill(f, buy), (None, False))
            self.assertEqual(fill(f, buy, True), (limit, False))

    def test_suspended(self):
        for x in (0, 9600, 10800):
            for buy in [True, False]:
                self.assertEqual(fill(prices(x, x, x, x), buy), (None, False))

    def test_cost(self):
        self.assertEqual(profit(10000, 10000, True), -300000)
        self.assertEqual(profit(10000, 10100, True), profit(10100, 10000, False))
        self.assertEqual(profit(10100, 10000, False, 0), 1000000)

    def test_inventory(self):
        rows = []
        for i, day in enumerate(pd.date_range("2021-12-15", periods=30)):
            for code, o, h in [
                ("X" if i == 0 else "Y", 10300, 10400),
                ("Z", 10000, 10200),
                ("W", 10000, 10100),
            ]:
                rows.append(
                    {
                        "day": str(day.date()),
                        "code": code,
                        "prev": 10000,
                        "open": o,
                        "high": h,
                        "low": 9900,
                        "close": 10000,
                        "last": 10000,
                    }
                )
        r, d = stats(pd.DataFrame(rows), False, "A卖")
        self.assertEqual(r["fixedHit"], 31)
        self.assertEqual(r["filledLots"], 60)
        self.assertAlmostEqual(d.fixed.iloc[0], d.cash.iloc[0])
        self.assertAlmostEqual(d.fixed.iloc[1], 333 * profit(10150, 10000, False) / 1e6)
        self.assertAlmostEqual(r["bp"], (r["openMean"] + r["laterMean"]) / 3)
        self.assertAlmostEqual(r["bp"], r["atOpen"] + r["afterOpen"])

    def test_holm(self):
        base = dict.fromkeys(
            [
                "bp",
                "before",
                "after",
                "trim",
                "double",
                "last",
                "noImprove",
                "noLarge",
                "adverse",
                "half",
                "cash",
                "fixed",
            ],
            1,
        )
        base.update(active=200, early=100, later=100, t=2.5)
        out = [
            dict(base, p=0.01),
            dict(base, p=0.015, fixed=-1),
            dict(base, p=0.016, later=99),
            dict(base, p=0.06),
        ]
        judge(dict(enumerate(out)))
        self.assertEqual([v["watch"] for v in out], [True, False, False, False])
        self.assertEqual([v["holm"] for v in out], [0.04, 0.045, 0.045, 0.06])

    def test_calendar(self):
        f = pd.read_parquet(HERE / "orders.parquet")
        self.assertEqual(len(f), 86200)
        self.assertFalse(f.duplicated(["day", "code"]).any())
        self.assertTrue(f.groupby("day")["rank"].nunique().eq(100).all())
        self.assertTrue(
            f.loc[f.open > 0, "prev"].equals(f.loc[f.open > 0, "reference"])
        )


if __name__ == "__main__":
    unittest.main()
