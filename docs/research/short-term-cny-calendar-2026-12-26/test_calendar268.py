import json
import unittest

import numpy as np
import pandas as pd
from calendar268 import HERE, build, change, model, summary
from check268 import fit, permutation


class CalendarTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.df, cls.dates = build()
        cls.mid = cls.df[cls.df.key == "mid"]
        cls.results = json.loads((HERE / "results.json").read_text())["cases"]

    def test_six_distinct(self):
        for _, g in self.df.groupby(["key", "year"]):
            self.assertEqual(g[g.phase >= 0].phase.tolist(), list(range(6)))
            self.assertTrue(g.day.is_unique)
            self.assertTrue((g.dow < 5).all())
            self.assertFalse((g.mmdd == "01-01").any())

    def test_extended_holiday(self):
        f = self.mid[self.mid.year == 2020].set_index("phase")
        self.assertEqual(f.loc[2, "day"], "2020-01-23")
        self.assertEqual(f.loc[3, "day"], "2020-02-03")
        self.assertIn("2024-02-29", self.mid.day.tolist())

    def test_cash(self):
        bars = {"a": (100, 99, 10), "b": (97, 96, 3)}
        self.assertEqual(change(bars, "a", "b", 0), 1)
        self.assertEqual(change(bars, "a", "b", 1), 1)

    def test_cutover(self):
        for k in ["open", "future"]:
            x = self.df[self.df.key == k]
            self.assertTrue(x.jump.notna().equals(x.phase == 2))

    def test_matching(self):
        a = self.results["mid"]["annual"][0]
        terms = []
        for d in self.mid[(self.mid.year == 2005) & (self.mid.phase >= 0)].mmdd:
            terms.append(
                self.mid[(self.mid.mmdd == d) & (self.mid.phase == -1)].y.mean()
            )
        self.assertAlmostEqual(a["sameBase"], sum(terms))

    def test_partial_match(self):
        fake = self.mid.copy()
        day = fake[(fake.year == 2005) & (fake.phase == 0)].mmdd.iloc[0]
        fake = fake[~((fake.mmdd == day) & (fake.phase < 0))]
        self.assertIsNone(summary(fake)[0]["sameDiff"])

    def test_projection(self):
        # No holiday premium when calendar, weekday and year differences fully explain the levels.
        g = self.mid.copy()
        g["y"] = (
            pd.to_numeric(g.mmdd.str[-2:]) * 0.13
            + (g.year - 2016) * 0.02
            + g.dow * 0.004
        )
        self.assertAlmostEqual(model(g, full=False), 0)
        g.loc[g.phase >= 0, "y"] += 0.25
        self.assertAlmostEqual(model(g, full=False), 1.5)
        self.assertAlmostEqual(fit(g)["estimate"], 1.5)

    def test_cluster(self):
        for k in ["mid", "small", "future", "open", "close"]:
            g = self.df[self.df.key == k]
            for m, label in [(True, "monthly"), (False, "year")]:
                actual = fit(g, m)
                v = self.results[k][label]["combined"]
                self.assertAlmostEqual(actual["se"], v["se"])
                self.assertAlmostEqual(actual["estimate"], v["value"])

    def test_permutation(self):
        t = permutation([1, 1, 2, 2], np.array([True, True, False, False]))
        self.assertAlmostEqual(t["tail"], 1 / 3)
        q = self.results["mid"]["permutation"]
        self.assertTrue((np.diag(q["overlapMatrix"]) == 6).all())
        np.testing.assert_allclose(
            np.diag(q["matrix"]), [r["event"] for r in self.results["mid"]["annual"]]
        )


if __name__ == "__main__":
    unittest.main()
