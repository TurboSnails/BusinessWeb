import itertools
import json
import unittest
from datetime import date
from fractions import Fraction as F
from math import ceil, floor

import numpy as np
import pandas as pd
from audit355 import cdf, excess
from budget355 import BASE, HERE, counts, replay, sample
from render355 import render


class Check(unittest.TestCase):
    def test_mixed_signs(self):
        z = [(F("1.015"), [0.5, 0.4, 0.1]), (F("-1.005"), [0.6, 0.4])]
        for c in [0, 1, 2, 51, 102]:
            true = sum(
                z[0][1][j] * z[1][1][k]
                for j, k in itertools.product(range(3), range(2))
                if j * z[0][0] + k * z[1][0] < F(c * 2, 100)
            )
            self.assertLessEqual(cdf(z, [c], ceil)[0], true + 1e-10)
            self.assertGreaterEqual(cdf(z, [c], floor)[0], true - 1e-10)

    def test_exact_zero(self):
        self.assertEqual(cdf([(F(1), [0.7, 0.3])], [0, 100, 101], floor), [0, 0.7, 1])

    def test_starts(self):
        hits = np.array([0, 1, 4, 5, 6, 9])
        for w in [1, 2, 4, 9, 10]:
            expected = [sum(i <= v < i + w for v in hits) for i in range(11 - w)]
            self.assertEqual(counts(10, hits, w), np.bincount(expected).tolist())

    def test_same_day(self):
        g = pd.DataFrame(
            dict(
                pay=["2022-08-01", "2022-08-02"],
                listing=["2022-08-02", "2022-08-03"],
                gain=[4, 5],
                cash=[6, 7],
            ),
            index=[0, 2],
        )
        h = np.array([[1, 0], [3, 3], [2, 0]], dtype=np.uint8)
        net, peak, res, extra = replay(g, h, 2)
        np.testing.assert_array_equal(net, [12, -2])
        np.testing.assert_array_equal(peak, [3, 0])
        np.testing.assert_array_equal(extra, [0, 0])
        np.testing.assert_allclose(res, np.array([18, -2]) - 80 / 365)

    def test_excess(self):
        a, b, c = [date(2022, 8, k) for k in (1, 2, 4)]
        self.assertAlmostEqual(
            excess([(a, c, [0, 0, 1]), (b, c, [0.5, 0.5])]), 40 / 365
        )

    def test_universe(self):
        z = sample()
        self.assertTrue((z.loc[z.face == 10**9, "large"]).all())
        self.assertEqual((z.face == 10**9).sum(), 10)
        self.assertEqual((len(z), z.large.sum(), z.cross.sum()), (359, 117, 344))
        self.assertTrue((z["date"] < z["sub"]).all())

    def test_cost_and_controls(self):
        z = pd.read_csv(HERE / "issues.csv")
        r = json.loads((HERE / "results.json").read_text())
        for w in r:
            s = r[w]
            self.assertAlmostEqual(s["A"]["net"], s["A"]["before"] - 359)
            self.assertAlmostEqual(s["delta"], -z.loc[~z.large, "profit" + w].sum())
            self.assertAlmostEqual(s["B"]["net"], s["B"]["before"] - 117)
        old = json.loads((BASE / "results.json").read_text())
        self.assertAlmostEqual(
            r["1000"]["A"]["before"], old["simulation"]["all"]["theory"]
        )

    def test_gate(self):
        r = json.loads((HERE / "results.json").read_text())["100"]
        self.assertFalse(r["watch"])
        self.assertAlmostEqual(r["cash"]["mean"], r["B"]["net"] / 359)
        self.assertAlmostEqual(r["all"]["mean"], r["delta"] / 359)
        self.assertEqual(r["joint"], max(r["cash"]["p"], r["all"]["p"]))
        self.assertLess(r["B"]["q"][0], 0)
        self.assertLess(r["stress"]["time"], 0)
        self.assertLess(r["cash"]["t"], 3)

    def test_assets(self):
        for name, body in zip(["viewer.html", "RESULTS.md"], render()):
            self.assertEqual(body, (HERE / name).read_text())
            self.assertNotIn("__DATA__", body)


if __name__ == "__main__":
    unittest.main()
