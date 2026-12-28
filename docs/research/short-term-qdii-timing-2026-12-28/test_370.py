import unittest
from itertools import product

import numpy as np
from groups370 import Runs
from timing370 import Calendar, controls, replay, slots, summarize


class TestTiming(unittest.TestCase):
    def test_count_each_once(self):
        # Equal probabilities for schedules, even when the number of continuations varies.
        buy = [True] * 13
        sell = [True] * 13
        sell[3] = False
        buy[8] = False
        pool = Calendar(1, 12, [2, 3], sell, buy)
        exact = {
            ((a, a + 2), (b, b + 3))
            for a, b in product(range(1, 13), repeat=2)
            if a + 2 < b
            and b + 3 <= 12
            and sell[a]
            and sell[b]
            and buy[a + 2]
            and buy[b + 3]
        }
        self.assertEqual(len(exact), pool.count)
        self.assertEqual(exact, {tuple(pool.unrank(k)) for k in range(pool.count)})

    def test_empty(self):
        c = Calendar(1, 3, [], [False] * 4, [False] * 4)
        self.assertEqual(c.count, 1)
        self.assertEqual(c.unrank(0), [])
        with self.assertRaises(IndexError):
            c.unrank(1)
        with self.assertRaises(ValueError):
            Calendar(1, 3, [3], [True] * 4, [True] * 4)

    def test_crossing(self):
        t = [(1, 3), (5, 7), (9, 11)]
        fixed, pools = slots([1] * 6 + [2] * 6, t, [True] * 12, [True] * 12)
        self.assertEqual(fixed, [(5, 7)])
        self.assertEqual([c.count for c in pools.values()], [2, 2])

    def test_grouped_exact(self):
        ok = [True] * 14
        ok[8] = False
        c = Runs([1] * 14, [(1, 3), (4, 6), (9, 11)], ok, ok)
        valid = {
            ((a, a + 2), (a + 3, a + 5), (b, b + 2))
            for a, b in product(range(1, 14), repeat=2)
            if a + 7 <= b
            and b + 2 <= 13
            and 8 not in [a, a + 2, a + 3, a + 5, b, b + 2]
        }
        self.assertEqual(len(valid), c.count)
        self.assertEqual(valid, {tuple(c.unrank(k)) for k in range(c.count)})

    def test_cross_year_run(self):
        c = Runs([1] * 5 + [2] * 5, [(1, 3), (4, 6), (7, 9)], [True] * 10, [True] * 10)
        self.assertEqual(c.count, 1)
        self.assertEqual(c.unrank(0), [(1, 3), (4, 6), (7, 9)])

    def test_fees(self):
        w, d = replay(
            [1000] * 4,
            np.array([[[1, 2]], [[1, 3]]]),
            [100000, 99900, 99800.2, 99800.2],
        )
        np.testing.assert_allclose(w, [99800.2] * 2)
        np.testing.assert_allclose(d, [-0.1998] * 2)

    def test_endpoints(self):
        s = summarize(np.array([10, 10, 11, 9]), np.array([-2, -2, -4, -1]))
        self.assertEqual((s["win"], s["safer"], s["both"]), (2, 2, 1))

    def test_previous_close(self):
        # One day fully invested then one day flat. Next return uses preceding weight.
        s, paths = controls(
            np.array([1000, 1100, 550]),
            np.array([100000, 0, 0]),
            np.array([100000, 110000, 110000]),
            np.array([100000, 110000, 55000]),
            ["2024", "2024", "2025"],
        )
        self.assertEqual(s["total"]["weight"], 50)
        np.testing.assert_allclose(paths["annual"], [100000, 110000, 110000])
        np.testing.assert_allclose(paths["constant"], [100000, 105000, 78750])
        self.assertAlmostEqual(s["total"]["net"], 0)


if __name__ == "__main__":
    unittest.main()
