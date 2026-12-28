import json
import unittest
from decimal import Decimal as D
from types import SimpleNamespace

from audit380 import fill_limit, limit, simulate
from study380 import HERE, decision_b, drawdown, signals, value_series


def market():
    days = list(range(12))
    prices = [
        "1.03",
        "1.01",
        "1.02",
        "1.03",
        "1.01",
        "1.01",
        "1.02",
        "1.01",
        "1.01",
        "1.01",
        "1.01",
        "1.00",
    ]
    p = [(None, int(D(v) * 1000)) for v in prices]
    return SimpleNamespace(
        days=days,
        p={"c": p},
        closes={"c": dict(enumerate(prices))},
        nav={"c": dict.fromkeys(days, 1)},
        normal=set(),
        strict={("c", 4)},
        limits={"c": [(900, 1100)] * 12},
    )


def bar(i, flag=None, volume=5000000):
    return {
        "day": str(i),
        "price": D(1),
        "buy": True,
        "sell": True,
        "high": flag,
        "volume": volume,
    }


class Test(unittest.TestCase):
    def test_information(self):
        m = market()
        self.assertEqual(signals(m, "c", 3)[:5], [None, None, None, True, False])
        self.assertEqual(value_series(m, "c")[4]["action"], "sell")
        self.assertEqual(value_series(m, "c", lag=5)[6]["action"], "sell")

    def test_missing_retains(self):
        m = market()
        del m.nav["c"][1]
        v = value_series(m, "c")
        self.assertFalse(v[5]["target"])
        self.assertEqual(v[6]["action"], "buy")

    def test_no_old_order(self):
        v = value_series(market(), "c", strict=True)
        self.assertEqual(v[4]["action"], "blocked")
        self.assertEqual(v[5]["action"], "hold")

    def test_limit(self):
        self.assertEqual(limit(D("1.015"), "0.9"), D("0.914"))
        m = market()
        m.limits["c"][4] = (1010, 1200)
        self.assertEqual(value_series(m, "c")[4]["action"], "blocked")

    def test_cash_and_lot(self):
        v = value_series(market(), "c")
        self.assertAlmostEqual(
            v[4]["cash"], 100000 - 97000 * 1.03 + 97000 * 1.01 * 0.999
        )
        self.assertEqual(v[5]["units"] % 100, 0)
        self.assertGreaterEqual(v[5]["cash"], 0)
        self.assertLess(v[5]["cash"], 1.01 * 100 * 1.001)

    def test_cap_lot(self):
        self.assertEqual(fill_limit(9999, 1), 0)
        self.assertEqual(fill_limit(10000, 1), 100)
        self.assertEqual(fill_limit(400, 100), 400)

    def test_partial_reversal(self):
        rows = [bar(0, True), bar(1, False), bar(2), bar(3), bar(4, volume=400), bar(5)]
        v = simulate(rows, cap=100)
        self.assertEqual(v["curve"][4][1], 99600)
        self.assertEqual(v["orders"][1]["amount"], 300)
        self.assertFalse(v["pending"])

    def test_pending_missing(self):
        rows = [bar(0, True)] + [bar(j, volume=400) for j in range(1, 6)]
        v = simulate(rows, cap=100)
        self.assertEqual(v["curve"][5][1], 99200)
        self.assertTrue(v["pending"])

    def test_drawdown(self):
        self.assertAlmostEqual(drawdown([20, 25, 20, 30]), -20)

    def test_holm(self):
        s = json.loads((HERE / "results.json").read_text())
        all_tests = [v for f in s.values() for v in f.values()]
        for v in all_tests:
            self.assertAlmostEqual(
                v["holm"],
                min(
                    1,
                    max(
                        q["p"] * sum(w["p"] >= q["p"] for w in all_tests)
                        for q in all_tests
                        if q["p"] <= v["p"]
                    ),
                ),
            )
        self.assertFalse(any(v["watch"] for v in all_tests))

    def test_sensitivity_gate(self):
        b = json.loads((HERE / "results.json").read_text())["160723"]["B"]
        self.assertFalse(decision_b(dict(b, t=3, holm=0.01)))
        self.assertTrue(decision_b(dict(b, t=3, holm=0.01, late=1)))

    def test_capacity(self):
        q = json.loads((HERE / "audit.json").read_text())
        self.assertEqual(q["160723"]["overTotal"], 16)
        self.assertEqual(q["160723"]["max"]["ratio"], 245)


if __name__ == "__main__":
    unittest.main()
