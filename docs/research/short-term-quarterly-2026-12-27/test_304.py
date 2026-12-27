import datetime as dt
import hashlib
import json
import unittest

import numpy as np
import pandas as pd

from audit304 import exact
from carry304 import DATES, HERE, calc, check, fill, side, signal
from fetch304 import CACHE


class Rules(unittest.TestCase):
    def test_expiry(self):
        self.assertEqual(
            (DATES[0], DATES[-1], len(DATES)), ("2021-03-26", "2026-09-25", 23)
        )
        for d in map(dt.date.fromisoformat, DATES):
            self.assertEqual(d.weekday(), 4)
            self.assertNotEqual(d.month, (d + dt.timedelta(days=7)).month)

    def test_embargo(self):
        x = pd.DataFrame(
            {"amountS": 100, "volumeS": 1, "volumeF": 2, "amountF": 201},
            index=range(320, 480),
        )
        a = signal(x)
        x.loc[355:, "amountS"] = 300
        self.assertEqual(signal(x), a)
        self.assertIsNone(signal(x.drop(354)))
        x["volumeF"] = 0
        self.assertIsNone(signal(x))

    def test_directions(self):
        a = pd.DataFrame(
            {
                "volumeS": 4,
                "buyVolumeS": 2,
                "amountS": 402,
                "buyAmountS": 202,
                "volumeF": 2,
                "buyVolumeF": 1,
                "amountF": 205,
                "buyAmountF": 103,
                "lowS": 100,
                "highS": 101,
                "lowF": 102,
                "highF": 103,
            },
            index=[360, 361],
        )
        first = next(a.itertuples())
        self.assertEqual(side(first, "F", False), (1, 102))
        f, n = fill(a, True, 3, 0.01, 360, 362)
        self.assertEqual((n, f[0]["spot"], f[0]["future"]), (2, 101, 102))
        z, m = fill(a, False, 1, 0.01, 360, 361)
        self.assertEqual((m, z[0]["spot"], z[0]["future"]), (1, 100, 103))
        self.assertAlmostEqual(calc(f[:1] + z)[0], -0.02)
        self.assertEqual(calc(f, 2)[1], 2 * calc(f)[1])
        a["buyVolumeF"] = 2
        a["buyAmountF"] = 205
        self.assertFalse(fill(a, True, 1, 0.01, 360, 362)[0])

    def test_small_sample(self):
        self.assertEqual(exact([1, 2, 2, 1])["exact"], 0.0625)
        self.assertEqual(exact([1, -1])["exact"], 0.75)
        self.assertFalse(check({"trades": 4}))


class Archives(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.p = pd.read_csv(HERE / "periods.csv.gz")
        cls.o = pd.read_csv(HERE / "fills.csv.gz")
        cls.a = json.loads((HERE / "audit.json").read_text())
        cls.r = json.loads((HERE / "results.json").read_text())

    def test_data(self):
        for file, n in [("sources", 138), ("tickSources", 34)]:
            src = json.loads((HERE / (file + ".json")).read_text())
            self.assertEqual(len({r["url"] for r in src}), n)
            for r in src:
                self.assertEqual(len(r["sha"]), 64)
                f = CACHE / r["url"].split("/")[-1]
                if f.exists():
                    self.assertEqual(
                        hashlib.sha256(f.read_bytes()).hexdigest(), r["sha"]
                    )
        self.assertEqual(self.a["prints"]["mismatch"], 0)

    def test_signal_sets(self):
        z = self.p[self.p["mode"] == "base"]
        for key, g in z.groupby(z.rule.str.split("_").str[0]):
            a = g[g.rule == key + "_all"]
            b = g[g.rule != key + "_all"]
            self.assertEqual(sorted(a.expiry), DATES)
            self.assertEqual(sorted(b.expiry), DATES)
            self.assertTrue(
                (b.rule.str.endswith("_high") == b.premium.gt(0.0036)).all()
            )

    def test_capacity(self):
        self.assertTrue(
            self.o.loc[~self.o.forced, "participation"].between(0, 0.010000001).all()
        )
        self.assertTrue((self.o[self.o.forced].minute == 469).all())
        self.assertTrue(self.p.loc[self.p.quantity.eq(0), "net"].eq(0).all())
        self.assertTrue(self.p.loc[self.p.forced.gt(0), "alert"].all())
        self.assertFalse(self.p.loss.any())
        self.assertLess(self.a["audit"]["maxError"], 0.000001)

    def test_stress(self):
        for k, row in self.r.items():
            self.assertEqual(check(row), row["watch"])
            for m, profit in row["profit"].items():
                z = self.p[(self.p.rule == k) & (self.p["mode"] == m)]
                self.assertEqual(len(z), row["n"])
                self.assertAlmostEqual(10000 * ((1 + z.net).prod() - 1), profit)
                self.assertTrue(np.allclose(z.gross - z.cost - z.cash, z.net))

    def test_seconds(self):
        pairs = pd.read_csv(HERE / "pairs.csv.gz")
        self.assertEqual(len(self.a["seconds"]), 10)
        for a in self.a["seconds"]:
            q = pairs[(pairs.rule == a["rule"]) & (pairs.expiry == a["expiry"])]
            self.assertAlmostEqual(q[q.entry].qty.sum(), a["secondQty"])
            self.assertAlmostEqual(q[~q.entry].qty.sum(), a["secondQty"])
            self.assertAlmostEqual(q[q.forced].qty.sum(), a["forced"])
            self.assertAlmostEqual(q.pnl.sum(), a["secondPnl"])


if __name__ == "__main__":
    unittest.main()
