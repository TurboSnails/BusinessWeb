import json
import unittest
from hashlib import sha256

import pandas as pd
from render383 import render
from study383 import ARCH, HERE, signal


class Study(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.z = pd.read_csv(HERE / "issues.csv", dtype={"code": str})
        cls.data = json.loads((HERE / "results.json").read_text())

    def test_inputs(self):
        for path, h in self.data["inputs"].items():
            self.assertEqual(sha256((ARCH / path).read_bytes()).hexdigest(), h)
        self.assertEqual(self.z.code.nunique(), 968)
        self.assertEqual(
            self.z.period.value_counts().to_dict(),
            {"early": 101, "mid": 482, "bridge": 26, "late": 359},
        )

    def test_prior_only(self):
        z = self.z.head(14).copy()
        z["sub"] = "2020-01-02"
        z["listing"] = ["2020-01-01"] * 10 + ["2020-01-02"] * 4
        z["gain"] = [-1] * 10 + [9999] * 4
        z["expected"] = [1] * 10 + [-9999] * 4
        x = signal(z)
        self.assertTrue(x.seen.eq(10).all())
        self.assertTrue(x.B.all())
        self.assertFalse(x.A.any())

    def test_warmup_and_zero(self):
        z = self.z.head(12).copy()
        z["listing"] = "2020-05-05"
        z["sub"] = ["2020-05-05", "2020-05-06"] * 6
        z["gain"] = z["expected"] = 0.0
        x = signal(z)
        self.assertTrue(x.A.iloc[::2].all())
        self.assertFalse(x.B.iloc[1::2].any())

    def test_ties(self):
        z = self.z.head(11).copy()
        z["listing"] = "2020-05-05"
        z["sub"] = "2020-05-06"
        z["gain"] = 1.0
        z.loc[z.code.idxmin(), "gain"] = -99.0
        self.assertTrue(signal(z.iloc[::-1]).A.all())

    def test_signal_does_not_use_own_listing(self):
        self.assertTrue((self.z.listing > self.z.pay).all())
        self.assertTrue((self.z.pay > self.z["sub"]).all())
        self.assertTrue((self.z["last"].fillna("") < self.z["sub"]).all())
        for k in ["A", "B"]:
            self.assertEqual(self.z.groupby("sub")[k].nunique().max(), 1)
            self.assertFalse(self.data["tests"][k]["watch"])
            self.assertEqual(self.z.loc[self.z["sub"] >= "2020", k].all(), True)

    def test_proof(self):
        proof = json.loads((HERE / "proof.json").read_text())
        self.assertEqual(len(proof), 127)
        self.assertEqual(sum(bool(r.get("mirror")) for r in proof.values()), 21)
        self.assertTrue(
            all(
                r["offerHash"]
                and r["cap"]
                and r["stockOK"]
                and r["subOK"]
                and r["payOK"]
                for r in proof.values()
            )
        )
        self.assertTrue(all(t["sha256"] for r in proof.values() for t in r["notices"]))

    def test_early_and_bridge(self):
        z = self.z[self.z["sub"].str.startswith("2018")]
        self.assertEqual(len(z), 67)
        self.assertGreater(z.gain.mean(), 0)
        self.assertLess(z.expected.sum() / z.hands.sum(), 0)
        self.assertLess(z.expected.sort_values().iloc[2:].sum(), 0)
        self.assertGreater(z.expected.sort_values().iloc[3:].sum(), 0)
        self.assertEqual(len(self.z[self.z.period.eq("bridge")]), 26)
        self.assertEqual(self.z.qq.notna().sum(), 119)

    def test_render(self):
        page = render()
        self.assertNotIn("__DATA__", page)
        self.assertEqual(page, (HERE / "viewer.html").read_text())
        self.assertIn("1205219054.PDF", page)


if __name__ == "__main__":
    unittest.main()
