import json
import unittest

import pandas as pd

from capital297 import DAYS, HERE, MODES, U, limits, size


class Capital(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        def read(name):
            return pd.read_csv(HERE / (name + ".csv.gz"))

        cls.r = json.loads((HERE / "results.json").read_text())
        cls.v = read("nav")
        cls.g = read("gaps")
        cls.f = read("fills")
        cls.x = read("exits")
        cls.c = read("attribution")
        cls.t = read("ranks")

    def test_budgets(self):
        for cap in [77777, 110000, 129625]:
            n = size(cap)
            self.assertEqual(n % 10, 0)
            self.assertLessEqual(n * cap * 10015, 40000 * U)
            self.assertGreater((n + 10) * cap * 10015, 40000 * U)
        self.assertEqual(limits("2022-07-29", 100001)[0], 0)
        self.assertEqual(limits("2022-08-01", 100001), (80001, 120001))

    def test_start(self):
        self.assertEqual(DAYS[-1], "2023-10-09")
        self.assertEqual(len(self.v), len(DAYS) * len(MODES) * 2)
        self.assertTrue((self.v.cash >= 0).all())
        self.assertTrue((self.f.cash >= 0).all())
        for k, z in self.v.groupby("account"):
            self.assertEqual(z.day.tolist(), DAYS)
            self.assertAlmostEqual(self.r["accounts"][k]["end"], z.equity.iloc[-1], 5)

    def test_bridge(self):
        self.assertAlmostEqual(self.r["prior"], self.r["diff"]["bridge"]["total"])
        self.assertEqual(self.r["accounts"]["bridge_exit"]["sales"], 280)
        self.assertEqual(len(self.g), 32)
        self.assertEqual(self.g.resume.count(), 5)
        z = self.v[self.v.reserved > self.v.before]
        self.assertEqual(set(z.account), {"bridge_exit", "bridge_hold"})

    def test_timing(self):
        for k, when, trade in [
            (113008, "2020-12-23", "2020-12-24"),
            (127003, "2022-05-20", "2022-05-23"),
            (128013, "2022-07-11", "2022-07-12"),
            (128114, "2023-07-29", "2023-07-31"),
        ]:
            z = self.f[(self.f.code == k) & (self.f.account == "checked_exit")]
            self.assertEqual(z.day.max(), trade)
            self.assertGreater(trade, when)
        self.assertEqual(len(self.r["accounts"]["notice_exit"]["frozen"]), 3)
        self.assertEqual(len(self.r["accounts"]["checked_exit"]["frozen"]), 0)

    def test_suspension(self):
        z = self.f[(self.f.code == 123007) & (self.f.account == "scheduled_exit")]
        self.assertFalse(z.day.between("2018-03-01", "2018-05-14").any())
        self.assertEqual(z[z.day == "2018-05-15"].qty.sum(), -300)
        self.assertEqual(self.r["accounts"]["scheduled_exit"]["counts"]["cash"], 33)

    def test_skip(self):
        for a, r in self.t.groupby("account"):
            self.assertEqual(len(r), 1360)
            self.assertEqual(
                sum(r.reason == "cash"), self.r["accounts"][a]["counts"].get("cash", 0)
            )
        self.assertTrue(
            (
                self.x[self.x.reason == "back"].close
                <= self.x[self.x.reason == "back"].cap
            ).all()
        )
        for a, z in self.x.groupby("account"):
            self.assertEqual(len(z), self.r["accounts"][a]["sales"])
            self.assertEqual(sum(z.reason != "back"), 4)

    def test_stress(self):
        for base, stress in [("checked", "slip"), ("notice", "stress")]:
            self.assertEqual(
                self.r["accounts"][base + "_hold"], self.r["accounts"][stress + "_hold"]
            )
            a, b = [
                self.x[self.x.account == k + "_exit"].set_index(["day", "code"])
                for k in [base, stress]
            ]
            self.assertTrue((a.op > b.op).all() and (a.close < b.close).all())
            self.assertTrue((a.op * 9950 // 10000 == b.op).all())

    def test_decomposition(self):
        for mode, g in self.c.groupby("mode"):
            self.assertAlmostEqual(
                (g.other + g["roundtrip"]).sum(), self.r["diff"][mode]["total"]
            )
            self.assertEqual(g.incomplete.sum(), 4)
            self.assertEqual(
                self.r["accounts"][mode + "_exit"]["frozen"],
                self.r["accounts"][mode + "_hold"]["frozen"],
            )


if __name__ == "__main__":
    unittest.main()
