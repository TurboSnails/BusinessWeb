import unittest

import numpy as np

from run285 import RULES, adjust, payoff, read, select


class TestPut(unittest.TestCase):
    def test_strike(self):
        snap = {
            "IO2505-P-4050": [],
            "IO2505-P-3950": [],
            "IO2505-C-4000": [],
            "IF2505": [0] * 7 + [4000],
        }
        self.assertEqual(select(snap, "IO", "2505"), "IO2505-P-3950")
        self.assertIsNone(select(snap, "MO", "2505"))

    def test_minimum(self):
        for px, fill in [(0.2, False), (0.4, False), (0.6, True)]:
            p = payoff(px, 100, 4000, 4100, 3900, -0.3)
            self.assertEqual(p["fill"], fill)
            self.assertEqual(p["credit"], 20 * fill)
            self.assertEqual(p["paid"], 10000 * fill)
            self.assertEqual(p["fee"], 34 * fill)
            self.assertAlmostEqual(p["r"][1] - p["r"][0], 0.015)

    def test_settlement(self):
        p = payoff(10, 0, 2800, 2800, 2820, -0.5)
        self.assertEqual(p["fee"], 30)
        self.assertAlmostEqual(p["r"][0], 930 / 280000)
        p = payoff(188, 1034.1, 8300, 8137, 7265.9, -0.542)
        self.assertAlmostEqual(p["r"][0], -84684 / 830000)

    def test_holm(self):
        a = read("results.json")
        for i, r in enumerate(a.values()):
            r["p"] = [0, 0.01 * (i + 1), 0]
        adjust(a)
        np.testing.assert_allclose(
            [r["holm"] for r in a.values()], [0.06, 0.1, 0.12, 0.12, 0.12, 0.12]
        )

    def test_positions(self):
        t = read("trades.json.gz")
        nav = read("nav.json.gz")
        for key, rows in t.items():
            self.assertEqual(len(rows), {"IO": 82, "HO": 47, "MO": 52}[key[:2]])
            for x in rows:
                self.assertLess(x["signal"], x["day"])
                self.assertEqual(len(x["marks"]), 5 if key[-1] == "W" else 1)
                self.assertEqual(x["settle"], x["marks"][x["expiry"]])
                self.assertGreater(x["prevOI"], 0)
                self.assertLessEqual(
                    x["K"] * 100 + 34,
                    max(v for d, v in nav[key].items() if d <= x["signal"]),
                )

    def test_balances(self):
        t = read("trades.json.gz")
        nav = read("nav.json.gz")
        for k in RULES:
            balance = 1000000
            for x in t[k]:
                self.assertGreaterEqual(balance, x["K"] * 100 + 34)
                p = x["main"]
                balance += p["credit"] - p["paid"] - p["fee"]
                self.assertEqual(nav[k][x["expiry"]], balance)
            self.assertEqual(balance, read("results.json")[k]["account"]["final"])

    def test_audit(self):
        z = read("checks.json")
        self.assertEqual(z["counts"]["trades"], 362)
        self.assertEqual(z["counts"]["settlements"], 10048)
        for k, v in z["table"].items():
            self.assertEqual(v["pos"] + v["neg"], read("results.json")[k]["net"])

    def test_bulletin(self):
        z = read("cross.json")
        self.assertEqual(
            (z["days"], z["n"], z["missing"], z["different"]), (164, 848, [], [])
        )

    def test_results(self):
        z = read("results.json")
        self.assertEqual(list(z), RULES)
        self.assertFalse(any(t["observe"] for t in z.values()))
