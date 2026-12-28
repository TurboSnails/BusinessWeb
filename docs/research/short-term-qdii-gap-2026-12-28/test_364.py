import unittest
from types import SimpleNamespace

from warning364 import account, gain, holm, signals, trade


class Cases(unittest.TestCase):
    def setUp(self):
        self.m = SimpleNamespace(
            days=list(range(30)),
            p={"x": [(1000, 1000)] * 30},
            limits={"x": [(900, 1100)] * 30},
            closed=set(),
        )

    def test_weekend(self):
        self.assertEqual(
            signals([1, 4], [(2, "溢价", "a"), (4, "溢价", "b"), (4, "停牌", "c")]),
            {1: ["a", "b"]},
        )

    def test_cost(self):
        self.assertAlmostEqual(gain(100, 100), 200 / 1001)
        self.assertAlmostEqual(gain(100, 101, 0), -1)

    def test_limit_in(self):
        self.m.p["x"][1] = (900, 1100)
        self.assertEqual(trade(self.m, "x", 0)["gain"], 0)

    def test_limit_out(self):
        self.m.p["x"][6] = (900, 900)
        self.m.closed.add(("x", 7))
        self.assertEqual(trade(self.m, "x", 0)["exit"], 8)

    def test_missing(self):
        self.m.p["x"][1] = None
        self.assertEqual(trade(self.m, "x", 0)["status"], "cash")

    def test_mark(self):
        self.m.closed.update(("x", k) for k in range(6, 27))
        self.assertEqual(trade(self.m, "x", 0)["status"], "marked")

    def test_delay(self):
        self.assertEqual(trade(self.m, "x", 0, 1)["entry"], 2)
        self.assertEqual(trade(self.m, "x", 0, 1)["exit"], 7)

    def test_overlap(self):
        a = [
            {"date": str(k), "exit": str(k + 2), "gain": 1.0, "status": "sold"}
            for k in range(4)
        ]
        self.assertEqual(account(a)["dates"], ["0", "2"])
        self.assertAlmostEqual(account(a)["returnPct"], -1.99)

    def test_holm(self):
        x = {i: {"p": p} for i, p in enumerate([0.05, 0.01, 0.011, 0.8])}
        holm(x)
        self.assertEqual([s["holm"] for s in x.values()], [0.10, 0.04, 0.04, 0.8])


if __name__ == "__main__":
    unittest.main()
