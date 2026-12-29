"""Run from this directory with python3 -B -m unittest -v test_389."""
import json
import math
import unittest

import run389 as r


class DividendTest(unittest.TestCase):
    def test_implied_points_with_price_move(self):
        # Ex-day reference 98, close 101, original price 100. A 2-point dividend.
        self.assertAlmostEqual(r.points([100, 101], [50, 50*101/98])[1], 2.)
        self.assertLess(r.points([100, 101], [100, 100])[1], 0)

    def test_windows_stop_before_execution(self):
        self.assertAlmostEqual(r.growth([1, 2, 3, 4, 999], list(range(5)), 4), 7/3-1)
        with self.assertRaises(ValueError):
            r.growth([0, 0, 3, 4], list(range(5)), 4)

    def test_ties_and_cuts(self):
        self.assertEqual(r.targets(-.5, -.5), (r.BASE, (0., 0., 1.)))
        self.assertEqual(r.targets(-.2, 0.), ((0., .6, .4), (0., .3, .7)))
        self.assertEqual(r.targets(.1, -.1), ((.6, 0., .4), (.3, 0., .7)))

    def test_cash_conservation(self):
        old = (.4, .7, .05)
        new, _, turn = r.rebalance(old, r.BASE, r.TRADE)
        traded = [abs(a-b) for a, b in zip(old, new)]
        self.assertAlmostEqual(sum(traded), sum(old)*turn)
        self.assertAlmostEqual(sum(new) + sum(a*c for a,c in zip(traded, r.TRADE)), sum(old))
        buy, _, _ = r.rebalance((0., 0., 0.), (1., 0., 0.), r.TRADE, initial=True)
        self.assertAlmostEqual(buy[0], 1/1.001)

    def test_holm_sorted_and_capped(self):
        self.assertEqual(r.holm({"a": .05, "b": .04}), {"a": .08, "b": .08})
        self.assertEqual(r.holm({"a": .7, "b": .6}), {"a": 1., "b": 1.})


class HistoryTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.report = json.loads((r.HERE / "results.json").read_text(encoding="utf-8"))
        cls.dates, cls.prices = r.load()

    def test_independent_signal_aggregation(self):
        # Aggregate by calendar half rather than slicing by trade-day boundaries.
        for code in ("300", "922"):
            sums = {}
            p, t = (self.prices[x + code] for x in ("csi_000", "csi_H00"))
            for i, day in enumerate(self.dates[1:], 1):
                h = 2*day.year + int(day.month > 6)
                sums[h] = sums.get(h, 0.) + p[i-1] - p[i]*t[i-1]/t[i]
            for row in self.report["decisions"]:
                day = r.date.fromisoformat(row["signal"])
                h = 2*day.year + int(day.month > 6)
                expected = (sums[h]+sums[h-1]) / (sums[h-2]+sums[h-3]) - 1
                self.assertTrue(math.isclose(row["growth"+code], expected, rel_tol=1e-8, abs_tol=1e-9))

    def test_independent_daily_nav(self):
        # Rebuild from units held at each trade, not recursively updated leg values.
        # Find the trade budget by bisection, independent of the production solver.
        decisions = self.report["decisions"]
        self.assertEqual(len(decisions), 39)
        for name in ("B", "E1", "E2", "H"):
            positions = [0., 0., 0.]
            peak, mdd = 1., 0.
            for j, row in enumerate(decisions):
                start = self.dates.index(r.date.fromisoformat(row["trade"]))
                end = self.dates.index(r.date.fromisoformat(row["through"]))
                self.assertEqual(str(self.dates[start-1]), row["signal"])
                weights = row.get(name, r.BASE if name == "B" else (1., 0., 0.))
                value = sum(positions) if j else 1.
                low, high = 0., value
                for _ in range(60):
                    mid = (low + high)/2
                    fee = sum(c*abs(mid*w-v) for c,w,v in zip(r.TRADE, weights, positions))
                    if mid+fee > value:
                        high = mid
                    else:
                        low = mid
                units = [low*w/self.prices[k][start] for k,w in zip(r.LEGS, weights)]
                # End close on a switch day is measured after the next trade.
                for i in range(start, end+1):
                    years = (self.dates[i]-self.dates[start]).days / 365.25
                    positions = [u*self.prices[k][i]*(1-c)**years
                                 for k,u,c in zip(r.LEGS, units, r.CARRY)]
                    nav = sum(positions)
                    if i == end:
                        if j != len(decisions)-1:
                            continue
                        nav -= sum(a*c for a,c in zip(positions, r.TRADE))
                    peak = max(peak, nav)
                    mdd = min(mdd, nav/peak-1)
            main = self.report["windows"]["full"][name]
            self.assertAlmostEqual(main["wealth"], nav, places=10)
            self.assertAlmostEqual(main["mdd"], mdd, places=10)
            self.assertAlmostEqual(math.prod(1+x[name] for x in self.report["annual"].values()), nav)

    def test_generated_results(self):
        new = json.loads(json.dumps(r.study(), allow_nan=False))
        def compare(a, b):
            if isinstance(a, dict):
                self.assertEqual(a.keys(), b.keys())
                for key in a:
                    compare(a[key], b[key])
            elif isinstance(a, list):
                self.assertEqual(len(a), len(b))
                for x, y in zip(a, b):
                    compare(x, y)
            elif isinstance(a, float):
                self.assertTrue(math.isclose(a, b, rel_tol=1e-10, abs_tol=1e-10))
            else:
                self.assertEqual(a, b)
        compare(new, self.report)
        for t in new["tests"].values():
            self.assertEqual(len(t["shiftedScores"]), 39)
            self.assertFalse(t["watch"])


if __name__ == "__main__":
    unittest.main()
