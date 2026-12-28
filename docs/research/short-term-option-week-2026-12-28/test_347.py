import json
import unittest

import numpy as np
import pandas as pd

from study347 import HERE, SYMS, adjust, evaluate, load, schedule, tape


class Expiration(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.days, cls.data = load()
        cls.events = pd.read_csv(HERE / "trades.csv.gz")
        cls.tests = json.loads((HERE / "results.json").read_text())["tests"]
        cls.audit = json.loads((HERE / "audit.json").read_text())

    def test_calendar(self):
        windows = list(schedule(self.days))
        self.assertEqual(len(windows), 298)
        self.assertEqual(sum(w[-1] for w in windows), 7)
        for month, a, b, c, d, holiday in windows:
            self.assertEqual(self.days[c].weekday(), 3 if holiday else 4)
            self.assertEqual(self.days[c].strftime("%Y-%m"), month)
            self.assertTrue(a < b < c < d)
            self.assertIn(c - b, [4, 5])

    def test_fee_and_ex(self):
        q = tape(self.days, "OEF", self.data["OEF"])
        q[["cl", "op"]] = 100.0
        q["div"] = 0.0
        _, _a, b, c, _, _ = next(schedule(self.days))
        q.loc[self.days[b], "div"] = 6.0
        q.loc[self.days[c], "div"] = 1.0
        z, _ = evaluate(q)
        r = z.iloc[0]
        self.assertAlmostEqual(r.net, 100.95 / 100.05 - 1)
        self.assertAlmostEqual(r.prior, 0.06)
        self.assertAlmostEqual(r.later, 0)
        self.assertEqual(r.coupon, r.qty)

    def test_incomplete_tape(self):
        raw = dict(self.data["QQQ"])
        raw["rows"] = [*raw["rows"]]
        raw["rows"][0] = [10.0, 11.0, 12.0, 9.0, 0.0, 11.0]
        with self.assertRaises(AssertionError):
            tape(self.days, "QQQ", raw)

    def test_split(self):
        q = tape(self.days, "IWM", self.data["IWM"])
        self.assertEqual(q.loc["2005-06-08", "unit"], 2)
        self.assertEqual(q.loc["2005-06-09", "unit"], 1)
        self.assertTrue((self.events.sold == self.events.qty).all())

    def test_cash_and_replay(self):
        for s in SYMS:
            z = self.events[self.events.fund == s]
            self.assertTrue((z.freeAfter >= 0).all())
            self.assertTrue(
                np.allclose(
                    100000 + (z.proceeds + z.coupon - z.cost).cumsum(), z.wealth
                )
            )
            self.assertTrue(np.allclose((1 + z.net).cumprod(), z.nav))
            self.assertAlmostEqual(
                self.audit[s]["balance"], z.wealth.iloc[-1], places=5
            )
            self.assertEqual(z.loc[z.month == "2020-03", "qty"].item(), 0)
            self.assertFalse(self.tests[s]["watch"])

    def test_calendar_spreads(self):
        for s in SYMS:
            z = self.events[self.events.fund == s]
            self.assertTrue(np.allclose(z.net - (z.prior + z.later) / 2, z["diff"]))
            self.assertTrue(
                np.allclose(
                    z.loc[z.qty > 0, "net"],
                    (z.proceeds + z.coupon)[z.qty > 0] / z.loc[z.qty > 0, "cost"] - 1,
                )
            )
            self.assertAlmostEqual(
                z["diff"].mean(), self.tests[s]["parts"]["all"]["diff"]
            )

    def test_holm(self):
        r = {
            k: {"p": v, "screen": True}
            for k, v in zip(SYMS, [0.01, 0.011, 0.2, 0.9], strict=True)
        }
        adjust(r)
        self.assertEqual([v["holm"] for v in r.values()], [0.04, 0.04, 0.4, 0.9])


if __name__ == "__main__":
    unittest.main()
