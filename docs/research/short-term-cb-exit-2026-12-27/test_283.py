import unittest

from exit283 import DS, HERE, IX, buy, execute, inventory, m, pick


class Tests(unittest.TestCase):
    def test_picks(self):
        sample = {"3": (130001, -1), "2": (130000, 0), "1": (120000, 1000)}
        self.assertEqual(pick(sample, "P"), ["2", "1"])
        self.assertEqual(pick(sample, "D"), ["3", "1", "2"])
        self.assertEqual(pick(sample, "B"), ["1", "2", "3"])

    def test_limits(self):
        self.assertFalse(buy(120, 100, m.CHANGE, 120000))
        self.assertTrue(buy(120, 100, "2022-07-29", 120000))
        self.assertFalse(buy(119, 100, m.CHANGE, 118999))

    def test_lots(self):
        base, st = inventory(
            {"a": (100000, 2), "b": (110000, 3)},
            "B",
            IX[m.CHANGE],
            {"a": {m.CHANGE: (100, 100, 1)}},
        )
        self.assertEqual(st["b"], "missing")
        self.assertEqual(base["a"][0], 330)

    def replay(self, s=100, c=99, cash=14000, lag=0):
        i = IX[m.CHANGE]
        d, e, f, g = DS[i : i + 4]
        return execute(
            {"a": (300, cash)},
            i,
            i + 3,
            "A",
            {"a": {d: (100, 100, 9), e: (s, c, 9), f: (95, 98, 8), g: (101, 105, 9)}},
            {(x, "a"): ("E", 100) for x in [d, e, f, g]},
            {"a": {f: 1}},
            lag=lag,
        )

    def test_two(self):
        a, b = self.replay()
        self.assertAlmostEqual(a["pnl"], 300 * (100 * 0.9985 - 99 * 1.0015))
        self.assertEqual(b["sell"], 95)

    def test_floor(self):
        self.assertEqual(self.replay(s=80)[0]["action"], "floor")

    def test_block(self):
        for a in [self.replay(c=120), self.replay(c=115, cash=0)]:
            self.assertEqual(len(a), 1)
            self.assertEqual(a[0]["action"], "blocked")
            self.assertAlmostEqual(a[0]["pnl"], 300 * (-5 * 0.9985 - 1))

    def test_late(self):
        (a,) = self.replay(lag=1)
        self.assertEqual(a["price"], 95)
        self.assertEqual(a["coupon"], 1)

    def test_full(self):
        z = m.read(HERE / "results.json")
        self.assertEqual([k for k in z if z[k]["observe"]], ["PA"])
        self.assertEqual(z["PA"]["sold"], 280)
        self.assertAlmostEqual(
            z["PA"]["total"], m.read(HERE / "audit.json")["all"]["total"]
        )
        self.assertEqual(z["PA"]["new_n"], 24)
