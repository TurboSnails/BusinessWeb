import json
import unittest

import numpy as np
import pandas as pd
from study350 import EVENTS, HERE, digest, eligible, engine

account, fund, size = engine.account, engine.fund, engine.size


class Orders(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.data = json.loads((HERE / "results.json").read_text())
        cls.z = pd.read_csv(HERE / "orders.csv.gz", dtype={"code": str})
        cls.z = cls.z[cls.z["mode"] == "normal"]
        cls.target = cls.z[cls.z["rank"] == 0]

    def test_hash(self):
        self.assertEqual(digest(), self.data["hash"])

    def test_lots(self):
        self.assertEqual(size(199), 100)
        self.assertEqual(size(101, True), 200)
        self.assertEqual(size(51, True, True), 200)
        self.assertEqual(size(100.00000001, True), 100)
        self.assertEqual(size(99.99999999), 100)

    def test_existing(self):
        a = pd.read_csv(HERE / "eligibility.csv.gz")
        self.assertEqual(len(a), 431)
        use = a[a.reason == "use"]
        self.assertEqual(set(use.id), set(self.target.id))
        self.assertTrue((use.entry < use.date).all())
        self.assertFalse(use.duplicated(["year", "code"]).any())
        self.assertTrue((use.q > 0).all())

    def test_fund(self):
        op = np.full(40, 5.0)
        cl = op.copy()
        op[12] = 4.4
        div = [(3, 6, 1.0), (4, 9, 0.1), (13, 19, 0.2), (14, 20, 1.0)]
        d = fund((op, cl, div), 2, 12, 2000, 1)
        self.assertEqual(d["fundEnd"], 13)
        self.assertEqual(d["dividend"], 90)
        self.assertEqual(d["fundPnL"], 80)
        op[3] = 5.26
        self.assertEqual(fund((op, cl, div), 2, 12, 2000, 1)["fundQ"], 0)

    def test_cash(self):
        d = self.target.copy()
        d["pnl"] = d.increment
        row = account(d, "C", None)
        self.assertEqual(row["pending"], 2)
        self.assertAlmostEqual(row["cash"] + row["mark"], row["pnl"])
        self.assertTrue((d.loc[d.sold == 0, ["increment", "fundPnL"]] == 0).all().all())
        self.assertTrue((d.s == d.t + 1).all() and (d.b == d.s + 10).all())

    def test_peers(self):
        d = self.z
        self.assertTrue(d.groupby("id").code.nunique().eq(4).all())
        self.assertTrue(d.groupby("id").day.nunique().eq(1).all())
        self.assertTrue((d.i < d.t).all())
        for k, r in self.data["tests"].items():
            values = (d.increment + (d.fundPnL if k == "E" else 0)) / d.baseValue
            a = values.groupby([d.id, d["rank"]]).first().unstack()
            days = self.target.set_index("id").day
            self.assertAlmostEqual(
                (a[0] - a[[1, 2, 3]].mean(axis=1)).groupby(days).mean().mean(),
                r["relative"]["mean"],
            )
            self.assertFalse(r["watch"])

    def test_audit(self):
        a = json.loads((HERE / "audit.json").read_text())
        self.assertEqual(a["checked"], len(self.z) * 3)
        self.assertLess(max(a["stockMaxError"], a["fundMaxError"]), 0.00001)
        self.assertEqual(len(a["cash"]), 66)
        self.assertLess(max(r["required"] for r in a["cash"]), 5000000)
        e = pd.read_csv(HERE / "execution.csv")
        self.assertEqual(
            e.exitStatus.value_counts().to_dict(),
            {"sold": 233, "limit": 22, "haltOrSize": 2},
        )
        self.assertEqual(sorted(e.loc[e.wait.gt(20), "wait"]), [49, 69])
        self.assertEqual(e.blockedBy.eq("upper").sum(), 2)

    def test_no_same_date_inventory(self):
        z = pd.DataFrame(
            {
                "year": [2017] * 3,
                "j": [1] * 3,
                "code": ["002451"] * 3,
                "date": [1, 3, 4],
                "t": [1, 3, 4],
            }
        )
        inv = pd.DataFrame(
            [{"year": 2017, "j": 1, "code": "002451", "entry": 1, "q": 100, "i": 1}]
        )
        self.assertEqual(eligible(z, inv).reason.tolist(), ["early", "use", "repeat"])
        inv["q"] = 0
        self.assertTrue(eligible(z, inv).reason.eq("unfilled").all())

    def test_exclusion(self):
        blocked = pd.read_csv(EVENTS / "selection.csv.gz", usecols=["t", "j"])
        self.assertTrue(self.z[self.z["rank"] > 0].merge(blocked, on=["t", "j"]).empty)
        kept = pd.read_csv(HERE / "eligibility.csv.gz").query("reason=='use'")
        self.assertTrue((kept.date > kept.entry).all())
        self.assertTrue((kept.oldLow > kept.newHigh).all())
        self.assertEqual(len(kept), len(kept.drop_duplicates(["year", "code"])))
        self.assertEqual(set(kept.id), set(self.target.id))

    def test_diagnostics(self):
        d = json.loads((HERE / "diagnostic.json").read_text())
        self.assertAlmostEqual(d["price"] - d["fees"], self.target.increment.sum())
        self.assertAlmostEqual(d["fund"], self.target.fundPnL.sum())
        self.assertEqual(d["peak"], self.target.day.value_counts().idxmax())
        self.assertTrue(
            np.allclose(
                self.target.grossSale - self.target.due - self.target.stockFees,
                self.target.increment,
            )
        )

    def test_drilldown(self):
        rows = json.loads(
            (HERE / "viewer.html").read_text().split("const trades=")[1].split("\n")[0]
        )
        d = pd.DataFrame(rows)
        for k, t in self.data["tests"].items():
            for mode, s in t["cases"].items():
                for year, a in s["annual"].items():
                    y = d[d.year.eq(year) & d["mode"].eq(mode)]
                    self.assertEqual(len(y), a["n"])
                    self.assertAlmostEqual(y[k].sum(), a["pnl"])
                    self.assertEqual(y.status.eq("到期估值").sum(), a["pending"])


if __name__ == "__main__":
    unittest.main()
