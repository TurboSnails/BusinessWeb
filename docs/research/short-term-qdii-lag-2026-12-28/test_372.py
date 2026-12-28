import math
import unittest

import numpy as np
from lag372 import block_interval, counts, decompose, leg, pair, pooled, summarize


def sample(n=10):
    return [
        {
            "day": f"2025-01-{i + 1:02d}",
            "sell": True,
            "buy": True,
            "close": 1000 + 10 * i,
        }
        for i in range(n)
    ]


class TestLag(unittest.TestCase):
    def test_flat_fees(self):
        r = sample()
        for t in r:
            t["close"] = 1660
        p = pair(r, 0)
        self.assertAlmostEqual(p["one"]["bp"], 1e4 * math.log(999 / 1001))
        self.assertEqual(p["delta"], 0)

    def test_sign(self):
        p = pair(sample(), 0)
        self.assertGreater(p["sale"], 0)
        self.assertLess(p["rebuy"], 0)
        self.assertAlmostEqual(p["delta"], p["sale"] + p["rebuy"])

    def test_unavailable(self):
        r = sample()
        r[2]["sell"] = False
        p = pair(r, 0)
        self.assertEqual(p["two"], {"status": "blocked", "bp": 0})
        self.assertNotIn("sale", p)
        self.assertEqual(p["delta"], -p["one"]["bp"])

    def test_short(self):
        r = sample(7)
        self.assertEqual(leg(r, 0, 2)["status"], "short")
        self.assertEqual(leg(r, 0, 1)["status"], "on")

    def test_late(self):
        r = sample()
        r[6]["buy"] = False
        p = pair(r, 0)
        self.assertEqual(p["one"]["status"], "late")
        self.assertEqual(p["one"]["exit"], p["two"]["exit"])
        self.assertNotIn("sale", p)

    def test_mark(self):
        r = sample(8)
        r[7].update(buy=False, close=0)
        x = leg(r, 0, 2)
        self.assertEqual(x["status"], "marked")
        self.assertAlmostEqual(x["bp"], 1e4 * math.log(1020 * 0.999 / 1060))

    def test_no_split(self):
        r = sample()
        r[2]["split"] = 4
        with self.assertRaises(AssertionError):
            leg(r, 0, 1)

    def test_conflict(self):
        r = sample(20)
        self.assertEqual(counts([leg(r, i, 1) for i in [0, 5, 11]])["conflicts"], 1)

    def test_symmetry(self):
        m = {"A": {"one": 3, "two": 7}, "B": {"one": 8, "two": 14}}
        d = decompose(m, 11.5)
        self.assertEqual(d, {"timing": 5, "selection": 6, "lots": 0.5, "actual": 11.5})

    def test_ranking(self):
        p = [pair(sample(15), i) for i in range(5)]
        s = summarize(p)
        self.assertEqual(s["clean"], 5)
        self.assertAlmostEqual(s["trim"], sum(sorted(v["delta"] for v in p)[:2]) / 2)

    def test_calendar(self):
        a, b = sample(40)[:2]
        p = {"delta": 10, "sale": 12, "rebuy": -2, "two": {"status": "on"}}
        q = {"delta": -10, "two": {"status": "late"}}
        d1, d2 = a["day"], b["day"]
        stats, _ = pooled(
            [r["day"] for r in sample(40)],
            ["x", "y"],
            {"x": {d1: p, d2: q}, "y": {d1: p}},
        )
        self.assertEqual(stats["mean"], 0)
        self.assertEqual(stats["cleanDays"], 1)
        self.assertEqual(stats["onTime"], 10)
        self.assertIsNone(stats["early"])

    def test_constant(self):
        interval, empty = block_interval(np.full(80, 8.0))
        self.assertEqual((interval, empty), ([8.0, 8.0], 0))


if __name__ == "__main__":
    unittest.main()
