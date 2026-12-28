import unittest
from datetime import date, timedelta

import numpy as np
from inventory369 import grade, infer, simulate


def panel(n=14, warning=(0,)):
    return [
        {
            "day": str(date(2024, 12, 26) + timedelta(days=i)),
            "close": 1000,
            "warning": i in warning,
            "buy": True,
            "sell": True,
            "blocked": False,
        }
        for i in range(n)
    ]


class TestInventory(unittest.TestCase):
    def test_flat(self):
        s, j, h, _ = simulate(panel())
        self.assertEqual((s["done"], s["cashDays"], s["final"]), (1, 5, 99800))
        self.assertEqual(j[0]["tail"], 0.2)
        self.assertAlmostEqual(s["edge"], -199.8)
        self.assertEqual(h[0]["wealth"], 100000)
        self.assertEqual(h[1]["cash"], 99900)
        self.assertEqual(h[6]["units"], 99800)

    def test_rally_no_top_up(self):
        r = panel()
        r[6]["close"] = 1100
        s, j, h, _ = simulate(r)
        self.assertEqual(s["less"], 1)
        self.assertTrue(0 <= j[0]["tail"] < 110.11)
        self.assertAlmostEqual(h[6]["cash"] + h[6]["units"] * 1.1011, 99900)

    def test_repeated(self):
        s, j, _, _ = simulate(panel(13, range(13)), fee=0)
        self.assertEqual((s["done"], s["ignored"], s["edge"]), (2, 5, 0))
        self.assertEqual(j[0]["buy"], j[1]["signal"])

    def test_missed_sale(self):
        r = panel(warning=[0, 1])
        r[1]["sell"] = False
        s, j, _, _ = simulate(r)
        self.assertEqual(s["failed"], 1)
        self.assertEqual(j[0]["sell"], r[2]["day"])

    def test_reentry_wait(self):
        r = panel(warning=[0, 6, 7])
        r[6]["buy"] = False
        s, j, _, _ = simulate(r)
        self.assertEqual((j[0]["late"], s["done"], s["ignored"]), (1, 2, 1))

    def test_unclosed(self):
        r = panel(7)
        r[-1]["buy"] = False
        s, _, h, _ = simulate(r)
        self.assertEqual((s["open"], s["done"], h[-1]["wealth"]), (1, 0, 99900))

    def test_stress(self):
        r = panel(7)
        r[1]["blocked"] = True
        self.assertEqual(simulate(r, strict=True)[0]["failed"], 1)
        self.assertEqual(simulate(r, lag=2)[0]["done"], 0)
        self.assertEqual(simulate(r, slip=1)[1][0]["buyPrice"], 1001)
        self.assertEqual(simulate(r, slip=1)[1][0]["price"], 999)

    def test_missing_mark(self):
        r = panel(7, [])
        r[2]["close"] = 0
        self.assertEqual(simulate(r)[2][2]["wealth"], 100000)

    def test_decomposition(self):
        r = panel(30, [0, 6, 12, 18])
        for i, v in enumerate(r):
            v["close"] += 7 * i % 113
        s, j, _, logs = simulate(r)
        self.assertAlmostEqual(sum(logs), s["idleLog"] + sum(v["logGain"] for v in j))
        self.assertAlmostEqual(
            (1 + s["early"] / 100) * (1 + s["latePeriod"] / 100),
            1 + s["relative"] / 100,
        )
        self.assertAlmostEqual(
            s["trim"], 100 * np.expm1(s["idleLog"] + min(v["logGain"] for v in j))
        )

    def test_gate(self):
        self.assertIsNone(infer(np.zeros(50), "513000")["t"])
        a = {
            "done": 30,
            "edge": 1,
            "open": 0,
            "early": 1,
            "latePeriod": 1,
            "trim": 1,
            "omit": {"2024": 1},
        }
        out = {
            i: {
                "cases": {"main": a, "stress": {"edge": 1, "open": i == 1}},
                "p": p,
                "t": 2.5,
            }
            for i, p in enumerate([0.01, 0.012, 0.03, 0.04])
        }
        grade(out)
        self.assertEqual(
            [r["watch"] for r in out.values()], [True, False, False, False]
        )
        self.assertEqual([r["holm"] for r in out.values()], [0.04, 0.04, 0.06, 0.06])


if __name__ == "__main__":
    unittest.main()
