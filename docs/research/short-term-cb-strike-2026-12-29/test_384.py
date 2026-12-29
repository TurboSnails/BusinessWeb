import json
import unittest

import pandas as pd
from render384 import render
from study384 import HERE, choose, digest
from terms384 import strike


class Strike(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.r = json.loads((HERE / "results.json").read_text())
        cls.z = pd.read_csv(HERE / "issues.csv", dtype={"code": str, "stock": str})

    def test_clauses(self):
        self.assertEqual(float(strike("初始转股价格为【7.89】元/股")), 7.89)
        self.assertEqual(
            float(strike("转股价格为5.80元。转股价格按四舍五入原则精准到0.01元。")), 5.8
        )
        with self.assertRaises(ValueError):
            strike("转股价4.80元，转股价4.81元")

    def test_exact_and_tie(self):
        a = pd.DataFrame(
            {
                "code": ["000003", "000002", "000001"],
                "sub": ["d"] * 3,
                "live": [True] * 3,
                "close": ["5.80", "14.50", "9.99"],
                "strike": ["5.8", "14.5", "10.00"],
            }
        )
        x = choose(a)
        self.assertEqual(list(x.A), [True, True, False])
        self.assertEqual(list(x.B), [False, True, False])
        self.assertEqual(list(x.tie), [True, True, False])

    def test_unavailable(self):
        x = self.z.head(3).copy()
        x["sub"] = ["x", "y", "y"]
        x["live"] = [True, False, False]
        x.loc[1:, "close"] = None
        d = choose(x)
        self.assertFalse(d.B.any())
        self.assertFalse(d.A.iloc[1:].any())

    def test_sample(self):
        z = self.z
        self.assertEqual(
            (len(z), z.code.nunique(), z["sub"].nunique()), (765, 765, 534)
        )
        self.assertEqual((z.A.sum(), z.B.sum(), z.parity.eq(100).sum()), (384, 178, 6))
        self.assertTrue((z.disclosed <= z.prev).all() and (z.prev < z["sub"]).all())
        self.assertTrue(z.live.all() and (z.prev < "2023-08-01").all())
        self.assertTrue((z["sub"] < z.pay).all() and (z.pay < z.listing).all())
        self.assertEqual(self.r["hash"], digest())

    def test_no_leak(self):
        g = self.z[["sub", "code", "close", "strike", "live"]].sample(
            frac=1, random_state=384
        )
        d = choose(g).set_index("code").sort_index()
        self.assertTrue(
            d[["A", "B"]].equals(self.z.set_index("code").sort_index()[["A", "B"]])
        )

    def test_controls(self):
        for k in ["A", "B"]:
            x = self.z if k == "A" else self.z[self.z["count"] > 1]
            m = self.r["tests"][k]
            self.assertAlmostEqual(x[x[k]].expected.sum(), m["net"])
            self.assertAlmostEqual(
                x.expected.sum()
                if k == "A"
                else x.groupby("sub").expected.mean().sum(),
                m["base"],
            )
            self.assertAlmostEqual(
                sum(t["delta"] for t in m["annual"].values()), m["delta"]
            )
            self.assertAlmostEqual(m["delta"] / m["n"], m["benchmark"]["mean"])
            self.assertFalse(m["watch"])

    def test_allotment(self):
        a = json.loads((HERE / "audit.json").read_text())
        self.assertEqual(a["verified"], len(self.z))
        self.assertAlmostEqual(
            a["funds"]["A"]["sum"], 1000 * self.z.loc[self.z.A, "hands"].sum()
        )
        self.assertAlmostEqual(
            a["funds"]["B"]["sum"], 1000 * self.z.loc[self.z.B, "hands"].sum()
        )
        self.assertGreater(a["summary"]["B"]["exWorst"], 0)

    def test_ledger(self):
        rows = [
            json.loads(s)
            for s in (HERE.parents[2] / "research-py/factor-ledger/cn.jsonl")
            .read_text()
            .splitlines()
            if '"L384-strike"' in s
        ]
        self.assertEqual([r["factor"] for r in rows], ["L384_A", "L384_B"])
        self.assertEqual({r["source_hash"] for r in rows}, {digest()})

    def test_view(self):
        page = render()
        self.assertNotIn("__DATA__", page)
        self.assertIn("1205184093.PDF", page)
        self.assertEqual(page, (HERE / "viewer.html").read_text())


if __name__ == "__main__":
    unittest.main()
