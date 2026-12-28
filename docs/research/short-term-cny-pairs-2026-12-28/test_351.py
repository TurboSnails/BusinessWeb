import itertools
import json
import unittest

import numpy as np
import pandas as pd
from audit351 import prove
from panel351 import HERE, KEY, RANKS, historical, pair_industry, read
from selection351 import variance


def frame(left, right):
    return pd.DataFrame(
        [
            {"group": g, "code": str(n), **dict(zip(RANKS, vals, strict=True))}
            for g, arr in [("mid", left), ("large", right)]
            for n, vals in enumerate(arr)
        ]
    )


class TestPairs(unittest.TestCase):
    def test_boundary(self):
        self.assertEqual(len(pair_industry(frame([[0.5] * 3], [[0.7] * 3]))), 1)
        self.assertEqual(pair_industry(frame([[0.5] * 3], [[0.701, 0.5, 0.5]])), [])
        self.assertEqual(pair_industry(frame([[0.5] * 3], [])), [])

    def test_global(self):
        g = frame([[0.35] * 3, [0.54] * 3], [[0.36] * 3, [0.18] * 3])
        match = pair_industry(g)
        self.assertEqual([(i, j) for i, j, _ in match], [("0", "1"), ("1", "0")])
        self.assertEqual(match, pair_industry(g.iloc[::-1]))

    def test_lp(self):
        x = np.array([[0.2] * 3, [0.55] * 3])
        y = np.array([[0.25] * 3, [0.52] * 3, [0.4] * 3])
        n, loss = prove(x, y)
        self.assertEqual(n, 2)
        self.assertAlmostEqual(loss, 3 * (0.05**2 + 0.03**2))
        self.assertAlmostEqual(loss, sum(v for _, _, v in pair_industry(frame(x, y))))

    def test_history(self):
        dates = pd.bdate_range("2012-01-01", periods=21)
        meta = pd.DataFrame(
            {
                "pick": dates[-1],
                "industry": "A",
                "code": list("abcdef"),
                "group": ["mid"] * 3 + ["large"] * 3,
            }
        )
        a = pd.MultiIndex.from_product([dates, meta.code], names=["date", "code"])
        tape = pd.DataFrame(
            {
                "amount": 20.0,
                "volume": 8.0,
                "mcap_float": 1000.0,
                "traded": True,
                "close_adj": 100.0,
            },
            index=a,
        )
        tape.loc[(dates[0], "a"), "amount"] = 0.0
        tape.loc[(dates[0], "b"), "volume"] = 640.0
        out = historical(meta, tape)
        self.assertFalse(out.ready.iloc[0])
        self.assertTrue(out.covered.all())
        self.assertEqual(out.volBase.iloc[1], 8)
        self.assertAlmostEqual(out.riskRank.iloc[2], 0.6)

    def test_variance(self):
        x = pd.Series([1.0, 3.0, 9.0, 12.0])
        for n in [1, 2, 3, 4]:
            self.assertAlmostEqual(
                variance(x, n),
                np.var([np.mean(c) for c in itertools.combinations(x, n)]),
            )

    @classmethod
    def setUpClass(cls):
        cls.p = read("pairs")
        cls.r = json.loads((HERE / "results.json").read_text())["stats"]

    def test_disjoint(self):
        self.assertEqual(len(self.p), 5184)
        for _, g in self.p.groupby(KEY):
            self.assertEqual(len(set(g.mid) | set(g.large)), 2 * len(g))
        self.assertLessEqual(self.p[RANKS].abs().max().max(), 0.200000000001)

    def test_legs(self):
        for k in ["mid_", "large_"]:
            n = (
                (1 + self.p[k + "before"])
                * (1 + self.p[k + "gap"])
                * (1 + self.p[k + "post"])
            )
            np.testing.assert_allclose(n, 1 + self.p[k + "six"], rtol=0, atol=1e-12)

    def test_equal_years(self):
        for col in ["six", "before", "post", "gap", "preRatio", "postRatio"]:
            v = self.p.groupby(KEY)[col].mean().unstack()
            for k, d in [("cny", v.cny), ("oct", v.oct), ("contrast", v.cny - v.oct)]:
                row = self.r[k][col]
                self.assertAlmostEqual(d.mean(), row["mean"])
                self.assertAlmostEqual(d.loc[2016:].mean(), row["post2016"])
                self.assertEqual(int(d.gt(0).sum()), row["positive"])

    def test_selection(self):
        a = json.loads((HERE / "selection.json").read_text())
        for k, v in a.items():
            self.assertAlmostEqual(
                v["midChange"] - v["largeChange"],
                self.r[k]["six"]["mean"] - self.r[k]["unpaired_six"]["mean"],
            )

    def test_chart(self):
        data = json.loads(
            (HERE / "viewer.html").read_text().split("const data=")[1].split("\n")[0]
        )
        self.assertEqual([e["year"] for e in data], list(range(2006, 2024)))
        self.assertAlmostEqual(
            np.mean([e["cny"]["rho"] - e["oct"]["rho"] for e in data]),
            self.r["contrast"]["rho"]["mean"],
        )


if __name__ == "__main__":
    unittest.main()
