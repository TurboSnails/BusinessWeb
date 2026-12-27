"""Mechanical checks for L-300. No network or ZIP cache required."""

import json
import unittest

import numpy as np
import pandas as pd

from carry300 import HERE, account, holm, signal, windows
from data300 import raw, read
from inference300 import blocks, infer


class Mechanics(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.day, cls.high, cls.meta = read("ETH", raw())
        cls.rows = windows(cls.day, cls.high, 5)

    def test_threshold(self):
        for h in (5, 10):
            self.assertFalse(signal(0.0036 / h, h))
            self.assertTrue(signal(0.0036 / h + 0.00000001, h))
            self.assertFalse(signal(0.0003, h))

    def test_cash_timing(self):
        z = self.rows.iloc[0]
        self.assertAlmostEqual(z.cash, self.day.cash.iloc[1:6].sum())
        self.assertAlmostEqual(z.f, self.day.f.iloc[0])
        self.assertAlmostEqual(z.high, self.high.iloc[17:138].max())
        d = self.day.copy()
        d.iloc[1:6, d.columns.get_loc("cash")] += 1
        r = windows(d, self.high, 5).iloc[0]
        self.assertAlmostEqual(r.unit - z.unit, 5)
        self.assertEqual(r.active, z.active)

    def test_same_move(self):
        d = self.day.copy()
        d.loc[:, "spot17"] = d.mark
        d.loc[:, "perp17"] = d.mark
        d.loc[:, "cash"] = 0
        z = windows(d, self.high, 5)
        np.testing.assert_allclose(z.unit, -0.0018 * (z.S + z.S1), atol=1e-9)

    def test_coverage(self):
        self.assertEqual(self.meta["rateDiffs"], 0)
        self.assertEqual(self.meta["settlements"], 7398)
        self.assertEqual(self.meta["hours"], 59184)
        self.assertEqual(int(self.rows.missIn.sum()), 2)
        self.assertEqual(int(self.rows.missOut.sum()), 2)
        self.assertTrue(self.rows.loc["2020-12-16", "missOut"])
        self.assertEqual(
            self.rows.loc["2020-12-16", "S1"], self.day.loc["2020-12-21", "spot18"]
        )

    def test_no_future_skips(self):
        z = self.rows.loc["2020-12-16":"2020-12-22"].copy()
        z["active"] = True
        b, stats = account(z, 5)
        self.assertEqual(b.date.tolist(), ["2020-12-16", "2020-12-22"])
        self.assertEqual(stats["delayed"], 1)
        b, stats = account(z.iloc[-2:], 5)
        self.assertEqual(stats["missed"], 1)
        self.assertEqual(b.date.tolist(), ["2020-12-22"])

    def test_holm(self):
        x = {
            i: {"gates": {"g": True}, "p": p}
            for i, p in enumerate([0.018, 0.005, 0.012, 0.21])
        }
        holm(x)
        np.testing.assert_allclose(
            [r["holm"] for r in x.values()], [0.036, 0.02, 0.036, 0.21]
        )


class Verification(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.events = pd.read_csv(HERE / "events.csv.gz", parse_dates=["day"])
        cls.trades = pd.read_csv(HERE / "orders.csv.gz")
        cls.out = json.loads((HERE / "results.json").read_text())["tests"]
        cls.audit = json.loads((HERE / "audit.json").read_text())

    def test_cluster_t(self):
        idx = blocks()
        for k, v in self.out.items():
            z = self.events
            sub = z[(z.rule == k) & (z.hour == 17) & ~z.missIn & ~z.missOut].set_index(
                "day"
            )
            a, b = infer(sub, idx)
            for group, value in [("net", a), ("delta", b)]:
                self.assertAlmostEqual(value["mean"], v[group]["mean"])
                self.assertEqual(value["p"], v[group]["p"])
                score = np.zeros(81)
                for flag in [True] if group == "net" else [True, False]:
                    x = sub[sub.active == flag].net
                    for d, y in x.items():
                        score[(d.year - 2020) * 12 + d.month - 3] += (
                            (y - x.mean()) / len(x) * (1 if flag else -1)
                        )
                se = np.linalg.norm(np.convolve(score, np.ones(7))) / np.sqrt(7)
                self.assertAlmostEqual(value["mean"] / se, v[group]["t"])

    def test_orders(self):
        for (key, mode), g in self.trades.groupby(["rule", "mode"]):
            self.assertTrue((g.date.values[1:] > g.exit.values[:-1]).all())
            np.testing.assert_allclose(g.basis + g.funding - g.fees, g.pnl)
            np.testing.assert_allclose(g.pnl.cumsum() + 10000, g.nav)
            self.assertAlmostEqual(
                g.pnl.sum(), self.out[key]["accounts"][mode]["profit"]
            )

    def test_pass(self):
        self.assertEqual(
            {k for k, v in self.out.items() if v["watch"]}, {"BTC10", "ETH10"}
        )
        self.assertEqual(self.audit["days"]["both"], 429)
        for k in self.out:
            a = self.audit[k]
            self.assertLess(a["maxError"], 1e-6)
            self.assertLess(a["last"], "2025")
            self.assertLess(a["since23"]["plusCost"], 0)
            self.assertAlmostEqual(
                a["all"]["pnl"], self.out[k]["accounts"]["normal"]["profit"]
            )


if __name__ == "__main__":
    unittest.main()
