import unittest

from audit353 import HERE, read, table
from report353 import generate
from study353 import DS, IX, RULES, leg, valid
from view353 import render


class TestWarning(unittest.TestCase):
    def setUp(self):
        self.i = IX["2023-06-06"]
        self.q = {DS[j]: (100.0, 100.0, 1) for j in range(self.i - 1, self.i + 17)}

    def test_title(self):
        self.assertTrue(valid("关于转债可能满足赎回条件的提示性公告"))
        self.assertFalse(valid("关于预计满足赎回条件暨不行使提前赎回权的公告"))
        self.assertFalse(valid("关于已经触发赎回条件的公告"))
        self.assertFalse(valid("关于预计触发赎回条件的补充公告"))

    def test_cost(self):
        r = leg(self.q, {}, self.i)
        self.assertAlmostEqual(r["net"], -0.003)
        self.assertAlmostEqual(r["pnl"], -30.0)
        self.assertAlmostEqual(r["double"], -0.006)
        self.assertEqual(r["buyDay"], DS[self.i + 5])

    def test_coupon(self):
        r = leg(
            self.q, {DS[self.i]: 3.0, DS[self.i + 5]: 0.5, DS[self.i + 6]: 2.0}, self.i
        )
        self.assertAlmostEqual(r["net"], -0.008)

    def test_blocked(self):
        self.q[DS[self.i]] = (80.0, 90.0, 3)
        self.assertFalse(leg(self.q, {}, self.i)["sold"])
        del self.q[DS[self.i]]
        self.assertEqual(leg(self.q, {}, self.i)["net"], 0.0)

    def test_delay(self):
        del self.q[DS[self.i + 5]]
        self.q[DS[self.i + 6]] = (120.0, 110.0, 2)
        self.q[DS[self.i + 7]] = (121.0, 116.0, 4)
        r = leg(self.q, {}, self.i)
        self.assertEqual(r["lateDays"], 2)
        self.assertEqual(r["buy"], 121.0)
        self.assertAlmostEqual(r["net"], (100 * 0.9985 - 121 * 1.0015) / 100)

    def test_buy_failure(self):
        q = {k: v for k, v in self.q.items() if k < DS[self.i + 5]}
        r = leg(q, {}, self.i)
        self.assertTrue(r["stuck"])
        self.assertAlmostEqual(r["marked"], -0.003)
        self.assertAlmostEqual(r["net"], -1.0045)

    def test_delayed_order(self):
        self.q[DS[self.i]] = (118.0, 118.0, 1)
        r = leg(self.q, {}, self.i, 1)
        self.assertEqual(r["base"], 100)
        self.assertEqual(r["buyDay"], DS[self.i + 6])
        self.assertEqual(r["sell"], 100.0)

    def test_signals(self):
        z = table("events")
        self.assertTrue((z.day < z.entry).all() and (z.buyDay > z.entry).all())
        self.assertTrue(
            z.W.all() and (z.H ^ z.L).all() and (z.H == z.premium.ge(0.05)).all()
        )
        r = read(HERE / "results.json")
        for k in RULES:
            e = z[z[k]]
            self.assertEqual(len(e), r[k]["n"])
            self.assertAlmostEqual(e.groupby("entry").net.mean().mean(), r[k]["net"])
            self.assertGreaterEqual(r[k]["holm"], r[k]["p"])
            self.assertFalse(r[k]["watch"])

    def test_attribution(self):
        e = table("events").dropna(subset=["parity"])
        self.assertTrue(
            (e.net - e.parity - e.premiumPart - e.openDiff - e.cost)
            .abs()
            .lt(1e-10)
            .all()
        )

    def test_render(self):
        self.assertEqual(generate(), (HERE / "RESULTS.md").read_text())
        self.assertEqual(render(), (HERE / "viewer.html").read_text())


if __name__ == "__main__":
    unittest.main()
