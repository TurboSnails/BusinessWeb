import unittest

import numpy as np

from audit293 import UNIT, sell
from run293 import DS, HERE, eligible, infer, m, minus, signal_map
from stress293 import quality


class TestTurnover(unittest.TestCase):
    def test_only_preceding_volume(self):
        k = "123001"
        q = {
            k: {
                DS[i]: (110.0, 100.0, v)
                for i, v in enumerate([499, 500, 501, 501, 501])
            }
        }
        before = signal_map({k: (1, 0)}, q, {k: 500}, 0, 4)
        self.assertEqual(set(before), {(DS[2], k), (DS[3], k)})
        q[k][DS[3]] = (120.0, 140.0, 50000)
        self.assertEqual(before, signal_map({k: (1, 0)}, q, {k: 500}, 0, 4))

    def test_threshold_rounding(self):
        ds = ["2024-08-19", "2024-08-20", "2024-08-21"]

        def deal(o, c, cash):
            tape = {("k", ds[0]): (o, c, 500), ("k", ds[2]): (80000, 90000, 50)}
            return sell("k", ds[0], o, c, 10, cash, 100000, 2, ds, tape, {"k": {}})

        self.assertEqual(deal(80000, 99000, 1000 * UNIT)[0], "floor")
        self.assertEqual(deal(80001, 120000, 1000 * UNIT)[0], "blocked")
        extra = 100000 * 10 * 30
        self.assertEqual(deal(100000, 100000, extra - 1)[0], "blocked")
        self.assertEqual(deal(100000, 100000, extra)[0], "rebuy")

    def test_fallback(self):
        ds = ["2024-08-19", "2024-08-20", "2024-08-21"]
        tape = {("k", ds[0]): (100000, 120000, 20), ("k", ds[1]): (110000, 101000, 20)}
        flag, pnl, _, stale = sell(
            "k", ds[0], 100000, 120000, 10, 0, 100000, 2, ds, tape, {"k": {1: 2}}
        )
        self.assertEqual(flag, "blocked")
        self.assertTrue(stale)
        self.assertAlmostEqual(pnl, -10 * 0.9985 - 20)

    def test_aggregated_drop(self):
        rows = [{"pnl": v, "day": d} for v, d in [(4, 1), (5, 1), (8, 2), (-3, 3)]]
        self.assertEqual(minus(rows, 1), 5)

    def test_months(self):
        x = np.zeros(105)
        x[1:3] = [1, -1]
        r = infer(x)
        self.assertAlmostEqual(r["se"] ** 2, 0.5 / 105**2)

    def test_minute_units(self):
        rows = [
            [t, 100, 101, 99, 100, 50] for t in ["10:30", "11:30", "14:00", "15:00"]
        ]
        self.assertEqual(
            quality(rows, 60, (100000, 100000, 2000), "113000"), (100000, 100000, 500)
        )
        self.assertEqual(quality(rows, 60, (100000, 100000, 2000), "123000"), "volume")
        self.assertEqual(
            quality(rows[1:], 60, (100000, 100000, 150), "123000"), "incomplete"
        )

    def test_stale_gate(self):
        r = m.read(HERE / "results.json")["P"]
        r["t"] = 3
        r["stale"] = 0
        self.assertTrue(eligible(r))
        r["stale"] = 1
        self.assertFalse(eligible(r))

    def test_overlap(self):
        for r in m.read(HERE / "results.json").values():
            over = r["overlap"]
            self.assertEqual(
                r["n"], r["recent"]["n"] + over["newOnly"]["n"] + over["shared"]["n"]
            )
            self.assertAlmostEqual(
                r["value"],
                r["recent"]["value"]
                + over["shared"]["value"]
                + over["newOnly"]["value"],
            )
