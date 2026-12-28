import json
import unittest

import numpy as np
import pandas as pd
from study346 import HERE, account, digest, fund, size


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
        self.assertEqual(len(a), 895)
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
        self.assertAlmostEqual(a["residual"], 0.0)
        self.assertEqual(sorted([x["wait"] for x in a["open"]]), [109, 137])
        self.assertEqual(a["count"], len(self.target))


if __name__ == "__main__":
    unittest.main()
