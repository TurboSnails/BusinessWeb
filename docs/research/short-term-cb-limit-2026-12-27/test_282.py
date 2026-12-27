import unittest

import numpy as np
import pandas as pd

from limit282 import DAYS, DS, HERE, IX, NAV, account, m, match, trade
from stats282 import hac, holm, load, predict, screen


class TestLimit(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.f = load()
        cls.r = m.read(HERE / "results.json")

    def test_cap(self):
        i = IX["2022-08-02"]
        q = {DS[i - 1]: (100, 100.001, 20), DS[i]: (105.001, 102, 20)}
        self.assertEqual(trade(q, i, "C")["status"], "filled")
        q[DS[i]] = (105.002, 103, 30)
        self.assertEqual(trade(q, i, "C")["status"], "limit")
        self.assertEqual(trade(q, i, "C", free=True)["status"], "filled")
        q[DS[i]] = (120.001, 101, 30)
        self.assertEqual(trade(q, i, "C", free=True)["status"], "limit")

    def test_postpone(self):
        i = IX["2023-02-03"]
        q = {DS[i - 1]: (100, 100, 20), DS[i]: (101, 80, 1), DS[i + 2]: (64, 65, 1)}
        self.assertEqual(trade(q, i, "C")["delay"], 2)
        self.assertEqual(trade(q, i, "O")["net"], -1)
        q[DS[i + 3]] = (62, 66, 10)
        self.assertEqual(trade(q, i, "O")["sell"], 62)
        self.assertEqual(trade(q, i, "O", wait=1)["status"], "missing")

    def test_old_regime(self):
        i = IX["2020-04-01"]
        q = {DS[i - 1]: (100, 100, 1), DS[i]: (100, 65, 10), DS[i + 1]: (40, 68, 1)}
        self.assertEqual(trade(q, i, "C")["sell"], 65)
        self.assertEqual(trade(q, i, "O")["sell"], 40)

    def test_match(self):
        features = {i: [1, 2, 3, 4] for i in range(9)}
        names = {i: i for i in features}
        names[1] = 0
        self.assertEqual(match(features, {0, 2}, names)[0], [3, 4, 5, 6, 7])
        self.assertFalse(match(features, {0, 2, 3, 4}, names)[0])

    def test_causal(self):
        for _, v in pd.read_csv(HERE / "predictions.csv.gz").groupby("target"):
            a = pd.to_datetime(v.trained_through).dt.to_period("Q")
            b = pd.to_datetime(v.day).dt.to_period("Q")
            self.assertTrue((a < b).all())
            self.assertGreaterEqual(v.ntrain.min(), 200)
        self.assertLess(NAV[-1], "2023-11-01")
        self.assertTrue(self.f.consistent.all())
        self.assertTrue((self.f.signal < self.f.day).all())
        self.assertTrue((self.f.exit.dropna() < "2023-11-01").all())
        self.assertTrue(
            ((self.f.premium > self.f.prev_premium) == (self.f.group == "E")).all()
        )

    def test_no_future_fit(self):
        z = self.f[self.f.leg == "C"].copy()
        a = predict(z, "cb_day")
        z.loc[z.day >= "2023-07", "cb_day"] = 42.0
        b = predict(z, "cb_day")
        np.testing.assert_allclose(a.plus, b.plus)

    def test_stats(self):
        np.testing.assert_allclose(holm([0.09, 0.01, 0.03]), [0.09, 0.03, 0.06])
        y = np.sin(np.arange(300) * 0.6) + 0.2
        self.assertAlmostEqual(
            hac(y),
            sum(y)
            * np.sqrt(21)
            / np.linalg.norm(np.convolve(y - np.mean(y), np.ones(21))),
        )
        for t in self.r["tests"].values():
            self.assertFalse(screen(t))
            self.assertEqual(t["n"], t["paired"])

    def test_no_refill(self):
        x = pd.DataFrame(
            [
                {
                    "day": DAYS[0],
                    "code": str(i),
                    "status": "limit" if i < 10 else "filled",
                    "size": 12 - i,
                }
                for i in range(11)
            ]
        )
        a, _ = account(x, {})
        self.assertEqual(a["skips"], {"limit": 10, "budget": 1})
        self.assertEqual(a["n"], 0)

    def test_reconcile(self):
        paths = m.read(HERE / "accounts.json.gz")["paths"]
        scaled = m.read(HERE / "variable.json.gz")
        for k, v in paths.items():
            self.assertAlmostEqual(
                v["nav"][-1] - 1e6, sum(t["profit"] for t in v["orders"])
            )
            self.assertTrue(
                all(
                    t["qty"] % 10 == 0 and t["cost"] <= 100000 and t["day"] <= t["exit"]
                    for t in v["orders"]
                )
            )
            self.assertAlmostEqual(
                scaled[k]["nav"][-1], 1e6 + sum(o[3] for o in scaled[k]["orders"])
            )

    def test_pairs(self):
        x = pd.read_csv(HERE / "pairs.csv", dtype={"E": str, "L": str})
        z = self.f[self.f.leg == "C"].set_index(["day", "code"])
        for r in x.itertuples():
            a, b = z.loc[(r.day, r.E)], z.loc[(r.day, r.L)]
            self.assertNotEqual(a.stock, b.stock)
            self.assertEqual(
                (a.one, a["repeat"], a.limit), (b.one, b["repeat"], b.limit)
            )
            self.assertAlmostEqual(a.net - b.net, r.net)


if __name__ == "__main__":
    unittest.main()
