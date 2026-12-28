import json
import unittest
from decimal import Decimal as D

import numpy as np
import pandas as pd
from audit344 import expense, reconcile
from study344 import P, holm, inference, money, tail


class TestOrders(unittest.TestCase):
    def test_cash(self):
        self.assertEqual(reconcile(), 5178)

    def test_no_change(self):
        z = money(4, 4, 300000, 1, 0, 300, 4000, 4000)
        self.assertAlmostEqual(z["wait"], -3)
        self.assertAlmostEqual(z["yuan"], -840)
        self.assertAlmostEqual(z["double"], 2 * z["net"])

    def test_split(self):
        z = money(2, 1.6, 30100, 1.25, 0, 200, 300, 300)
        self.assertEqual(z["bought"], 37700)
        self.assertAlmostEqual(z["raw"], 0)

    def test_dividend(self):
        z = money(5, 4.9, 10000, 1, 0.10, 200, 5000, 5000)
        self.assertAlmostEqual(z["raw"], 0)

    def test_rounding(self):
        self.assertEqual(expense(D("5500.25"), 200), D("190.01"))

    def test_no_extra_overnight(self):
        q = pd.read_csv(P / "orders.csv.gz")
        np.testing.assert_allclose(q.wait + q.future - q.cost, q.net, atol=1e-8)
        np.testing.assert_allclose(q["tail"] + q.night, q.future, atol=1e-8)
        np.testing.assert_allclose(q.net * q.value / 10000, q.yuan, atol=1e-7)
        self.assertTrue((q.day < q.next).all())
        self.assertTrue((q.day.astype(str).str.slice(2, 6) < q.contract.str[2:]).all())

    def test_tail(self):
        self.assertEqual(tail(np.arange(-1, 20)), 0.5)

    def test_blocks(self):
        z = inference(np.arange(2, 44), np.array([[0, 1], [2, 3]]))
        self.assertEqual(z["p"], 1 / 3)

    def test_holm_and_gate(self):
        results = json.loads((P / "results.json").read_text())
        holm(results)
        self.assertAlmostEqual(results["IC"]["holm"], 0.0048)
        self.assertFalse(results["IM"]["watch"])
        self.assertTrue(all(r["blocks"] for r in results.values()))

    def test_audit(self):
        t = pd.read_csv(P / "timing.csv.gz")
        np.testing.assert_allclose(t.both, t.fut + t.etf - t.open, atol=1e-7)
        self.assertEqual(
            t.groupby("tag").size().to_dict(), {"hour": 2034, "minute": 4500}
        )
