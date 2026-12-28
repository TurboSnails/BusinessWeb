import json
import unittest
from datetime import date

import numpy as np
from history356 import ROOT, describe, make, per_lot, stats
from proof356 import capok, ratevalues
from render356 import render


class Checks(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.z = make()
        cls.results = json.loads((ROOT / "results.json").read_text())
        cls.proof = json.loads((ROOT / "proof.json").read_text())
        cls.audit = json.loads((ROOT / "audit.json").read_text())

    def test_dates(self):
        self.assertEqual(len(self.z), 482)
        self.assertTrue(self.z["sub"].between("2019-01-01", "2022-05-31").all())
        self.assertEqual(self.z.code.nunique(), 482)
        self.assertEqual(sum(self.z["sub"].str[:4] == "2019"), 126)
        self.assertTrue(
            ((self.z["sub"] < self.z.pay) & (self.z.pay < self.z.listing)).all()
        )
        self.assertTrue((self.z.volume > 0).all())

    def test_announcement(self):
        self.assertTrue(capok("每个账户的申购上限为1000手"))
        self.assertFalse(capok("每个账户的申购上限为100手"))
        self.assertEqual(
            ratevalues("网上中签率为0.00432829%网下配售比例为0.234567%"), ["0.00432829"]
        )
        self.assertEqual(
            ratevalues(
                "中签率为证券代码:002812股票简称:恩捷股份公告编号:2020-0120.0121868644%"
            ),
            ["0.0121868644"],
        )

    def test_rounding(self):
        self.assertEqual(
            set(self.z.loc[self.z.rate != self.z.em, "code"]), {"110060", "127024"}
        )
        self.assertLess(
            abs(self.results["emNet"] - self.results["parts"]["all"]["net"]), 0.001
        )
        self.assertEqual(sum("checkedHands" in row for row in self.proof.values()), 9)
        for row in self.proof.values():
            if "checkedHands" in row:
                v = row["values"][0]
                self.assertLess(
                    abs(row["checkedHands"] / row["numbers"] * 100 - float(v)),
                    10 ** (-len(v.split(".")[1])),
                )

    def test_correction(self):
        r = self.z[self.z.code == "110056"].iloc[0]
        self.assertIn("1205924775", r.notice)
        self.assertAlmostEqual(r.rate, 0.01806322)
        self.assertEqual(r.pay, "2019-03-21")
        days = (date.fromisoformat(r.listing) - date(2019, 3, 22)).days
        self.assertAlmostEqual(
            self.audit["delayDelta"], r.hands * per_lot(r.opening, days) - r.expected
        )

    def test_units(self):
        self.assertAlmostEqual(self.z.hands.max(), 5.200326348)
        self.assertAlmostEqual(per_lot(100, 365), -21.5)
        self.assertEqual(sum(self.z.gain < 0), 28)
        self.assertEqual(sum(self.z.opening < 100), 18)
        np.testing.assert_allclose(self.z.expected, self.z.rate * 10 * self.z.gain)

    def test_weighting(self):
        for k, v in self.results["parts"].items():
            self.assertAlmostEqual(v["mean"], v["lot"] * v["hands"] / v["n"])
        a = self.audit
        self.assertAlmostEqual(
            a["quantity"] + a["price"], a["recent"]["mean"] - a["early"]["mean"]
        )

    def test_scenarios(self):
        r = self.results
        self.assertEqual(stats(self.z), r["stats"])
        self.assertAlmostEqual(r["stats"]["t"], self.audit["t"])
        self.assertEqual(r["stats"]["months"], 41)
        self.assertAlmostEqual(
            r["checks"]["trim"], self.z.expected.nsmallest(472).mean()
        )
        self.assertAlmostEqual(
            r["checks"]["omit2019"], describe(self.z[self.z["sub"] >= "2020"])["mean"]
        )
        self.assertTrue(r["support"] and min(r["checks"].values()) > 0)

    def test_outputs(self):
        for path, text in zip(["RESULTS.md", "viewer.html"], render()):
            self.assertEqual((ROOT / path).read_text(), text)
            self.assertNotIn("__DATA__", text)


if __name__ == "__main__":
    unittest.main()
