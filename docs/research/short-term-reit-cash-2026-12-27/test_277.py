import unittest

from study277 import (
    BARS,
    account,
    capacity,
    eligible,
    evaluate,
    execute,
    holm,
    known,
    mid,
    np,
    trade,
)


def day(px=1000, cash=0, vol=1000000):
    return {
        "op": px,
        "cl": px,
        "mid": px,
        "ref": 100000 - cash,
        "close": px * 100,
        "div": cash,
        "v": vol,
        "a": 3000000,
    }


class Test(unittest.TestCase):
    def test_ex(self):
        a = [day(), day(980, 2000), day()]
        self.assertEqual(execute(a, 0, 1)["gross"], 0)
        self.assertEqual(execute(a, 1, 1)["cash"], 0)
        self.assertEqual(execute(a, 0, 1)["cash"], 200)

    def test_alignment(self):
        from study276 import simulate

        a = [day(), day(980, 2000), day(), day(), day()]
        for mode in ("base", "tick", "double"):
            self.assertAlmostEqual(
                trade(a, 0, 4, mode)["net"], simulate(a, -1, mode)["net"]
            )

    def test_miss(self):
        self.assertEqual(execute([day(1051), day()], 0, 1)["status"], "miss")

    def test_delay(self):
        q = [day(), day(900), day(980, 2000)]
        self.assertEqual(execute(q, 0, 1)["exit"], 2)
        self.assertEqual(execute(q, 0, 1)["gross"], 0)
        self.assertEqual(execute(q[:2], 0, 1)["status"], "loss")

    def test_liquidity(self):
        self.assertIsNone(eligible([day()] * 20, 19))
        self.assertIsNotNone(eligible([day()] * 20 + [day(vol=0)], 20))

    def test_known(self):
        self.assertFalse(known([("a", 2)], "a", 1, 1))
        self.assertTrue(known([("a", 2)], "b", 1, 1))

    def test_match(self):
        d = [1, 1, 1, 1, 10, 20]
        bars = {h: d[:5] for h in BARS}
        self.assertEqual(mid(d, bars), 1)
        bars[BARS[-1]][3] = 2
        self.assertIsNone(mid(d, bars))

    def test_capacity(self):
        self.assertEqual(capacity(9999), 0)
        f, (t, curve) = account(
            ["r", "x", "y"],
            {"x": [day(), day(980, 2000, 200000), day()]},
            {0: {"x": (3000000, 1000000)}},
            1,
        )
        self.assertEqual([a[3] for a in t], [10000, 2000, 8000])
        self.assertEqual(f["receivable"], 200)
        self.assertEqual(curve[-1][-1], 0)

    def test_adjust(self):
        self.assertEqual(
            holm({"x": 0.02, "y": 0.01, "z": 0.015}), {"y": 0.03, "z": 0.03, "x": 0.03}
        )

    def test_hac(self):
        x = np.arange(105, dtype=float).reshape(-1, 3)
        x[0, 1] = np.nan
        result = evaluate(x)
        self.assertEqual(result["days"], [35, 34, 35])
        self.assertEqual(result["avg"], [51, 53.5, 53])
