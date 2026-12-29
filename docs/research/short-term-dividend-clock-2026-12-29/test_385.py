import json
import unittest

import numpy as np
import pandas as pd
from study385 import HERE, adjust, calendar, daily, digest, pair, proceeds


class ClockTests(unittest.TestCase):
    def test_natural_month(self):
        days = pd.to_datetime(
            ["2019-02-08", "2019-03-08", "2019-03-11", "2019-03-29", "2019-04-29"]
        )
        self.assertEqual(calendar(days), {0: 1})

    def test_minimum(self):
        self.assertAlmostEqual(proceeds(5, 0.00126, 0.001), 5000 - 5 - 5.05 - 5)
        self.assertAlmostEqual(proceeds(30, 0.00126, 0.001), 30000 - 7.5 - 30.3 - 30)

    def test_weekend(self):
        r = pair(10, 10, 9980, 9980, 0.4, 10, 3, np.bool_(True), np.bool_(False))
        self.assertEqual(r["tax"], 40)
        self.assertAlmostEqual(r["net"], 40 - 9900 * 0.06 / 365)
        self.assertAlmostEqual(r["stress"], 30 - 9900 * 0.12 / 365)

    def test_same_exit(self):
        self.assertEqual(
            pair(20, 20, 19900, 19900, 0.5, 20, 0, np.bool_(False), np.bool_(False))[
                "net"
            ],
            0,
        )

    def test_failed_late_exit(self):
        r = pair(10, 0, 9980, -5, 0.4, 10, 10, np.bool_(True), np.bool_(True))
        self.assertEqual(r["tax"], 0)
        self.assertAlmostEqual(r["net"], -9900 * (1 + 0.2 / 365))

    def test_equal_day(self):
        z = pd.DataFrame({"date": ["a", "b", "b"], "net": [40.0, 0.0, 0.0]})
        from study385 import FIELDS

        for c in FIELDS:
            if c != "net":
                z[c] = 0
        self.assertEqual(daily(z).net.mean(), 20)

    def test_holm_and_gate(self):
        r = {
            k: {
                "days": 100,
                "events": 50,
                "net": 10,
                "t": 3,
                "p": p,
                "checks": {"x": v},
            }
            for k, p, v in [("A", 0.02, 1), ("H", 0.035, -1)]
        }
        adjust(r)
        self.assertTrue(r["A"]["watch"])
        self.assertEqual(r["H"]["holm"], 0.04)
        self.assertFalse(r["H"]["watch"])

    def test_export(self):
        r = json.loads((HERE / "results.json").read_text())
        self.assertEqual(digest(), r["hash"])
        z = pd.read_csv(HERE / "lots.csv.gz")
        self.assertTrue(
            np.allclose(z.price + z.tax + z.cost + z.exception + z.carry, z.net)
        )
        self.assertTrue((z.loc[z.blocked, "net"] == 0).all())
        for key, s in [("A", z), ("H", z[z.high])]:
            self.assertAlmostEqual(daily(s).net.mean(), r["tests"][key]["net"])
            self.assertEqual(r["tests"][key]["watch"], key == "H")


if __name__ == "__main__":
    unittest.main()
