import unittest

import numpy as np
from model410 import START, account, hac, market, run, trade


def bars(rows):
    return np.array([[START + s, o, h, l, c, v, 2] for s, o, h, l, c, v in rows], float)


def at(s, p=0.999, h=None, v=1e6):
    return s, p, h or p, p, p, v


class Checks(unittest.TestCase):
    def test_arm(self):
        a = bars(
            [
                at(0, 0.9),
                at(300),
                at(600, 0.99),
                at(900, 0.9899),
                at(1200, 0.8),
                at(1500, 0.999),
                at(1800, 1.01),
            ]
        )
        r = run(a, cutoff=START + 900)
        self.assertEqual(len(r), 1)
        self.assertEqual(r[0]["price"], 0.9899)
        self.assertEqual(r[0]["buy"], 0.999)
        self.assertEqual(r[0]["sell"], 1)
        self.assertLess(r[0]["net"], 0)

    def test_rearm_on_miss(self):
        a = bars(
            [
                at(0),
                at(300, 0.985),
                at(600),
                at(1200, 0.95),
                at(1500),
                at(1800, 0.98),
                at(2400, 0.987),
                at(2700, 1.01),
            ]
        )
        r = run(a, cutoff=START + 1800)
        self.assertEqual([x["reason"] for x in r], ["miss", "target"])

    def test_strict_cross(self):
        a = bars(
            [
                at(0, 0.98, 1.1),
                at(300, 0.99, 1),
                at(600, 0.999, 1.001),
                at(900, 0.992, 1.002),
            ]
        )
        self.assertEqual(trade(a, 0)[1], START + 600)
        self.assertEqual(trade(a, 0, 1.001)[1], START + 900)

    def test_wait(self):
        a = bars([at(0, 0.98), at(72 * 3600, 0.97, 1.01)])
        x, _ = trade(a, 0)
        self.assertEqual(x["reason"], "timeout")
        self.assertAlmostEqual(
            x["net"], 0.97 * 0.998 * 0.9995 / (0.98 * 1.002 * 1.0005) - 1
        )

    def test_failure(self):
        a = bars([at(0), at(96 * 3600 + 300, 0.98)])
        self.assertEqual(trade(a, 0)[0]["net"], -1)
        a[1, 0] -= 300
        self.assertEqual(trade(a, 0)[0]["reason"], "timeout")

    def test_capacity(self):
        a = bars([at(0, 0.98), at(300, 1.001, v=1e5)])
        r = trade(a, 0)[0]
        self.assertTrue(r["thin"])
        self.assertAlmostEqual(r["sellShare"], 0.01 / market(0.98))

    def test_cutoff(self):
        a = bars([at(0), at(300, 0.98), at(900, 0.99), at(1200, 1.01)])
        self.assertEqual(run(a), [])

    def test_no_overlap(self):
        a = bars(
            [
                at(0),
                at(300, 0.98),
                at(900, 0.99),
                at(1200),
                at(1500, 0.98),
                at(1800, 1.02),
                at(2100, 0.98),
            ]
        )
        self.assertEqual(len(run(a, cutoff=START + 2100)), 1)

    def test_drawdown(self):
        r = account(
            [
                {"reason": "target", "net": 0.1, "mark": -0.02},
                {"reason": "timeout", "net": -0.05, "mark": -0.1},
            ]
        )
        self.assertAlmostEqual(r["end"], 1045)
        self.assertAlmostEqual(r["dd"], -0.05)
        self.assertAlmostEqual(r["lowDD"], -0.1)

    def test_hac(self):
        v = np.array([0.01, -0.03, 0.01, 0.0, 0.0, 0.0])
        c = v - v.mean()
        w = np.maximum(0, 1 - np.abs(np.subtract.outer(np.arange(6), np.arange(6))) / 4)
        self.assertAlmostEqual(hac(v)["t"], v.sum() / np.sqrt(c @ w @ c))


if __name__ == "__main__":
    unittest.main()
