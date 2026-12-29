import json
import unittest

import numpy as np

import audit408
import study408 as s


class Ticket(unittest.TestCase):
    def setUp(self):
        self.days = [f"2020-03-{i:02d}" for i in range(1, 17)]
        self.flat = [10.,10.,30.,30.,.10]
        self.p = dict(stock="600001", quotes=[self.flat]*12)

    def test_failed_orders(self):
        for x in (None, [10.51,10,10.51,10.51,.1], [10.5,10,10.5,10.5,.05]):
            self.p["quotes"][0] = x
            self.assertFalse(s.trade(self.p, self.days, 1)["filled"])
        self.p.update(stock="688123", quotes=[[300,300,300,300,.2]]*12)
        self.assertFalse(s.trade(self.p, self.days, 1)["filled"])

    def test_defer_and_adjust(self):
        self.p["quotes"][1:4] = [[9,10,27,27,.1], None, [5,5,30,30,.1]]
        order = s.trade(self.p, self.days, 1)
        self.assertEqual(order["delay"], 2)
        self.assertEqual(order["gross"], 0)
        self.assertLess(order["stress"], order["net"])
        self.assertEqual(s.tax("2023-08-27"), .001)
        self.assertEqual(s.tax("2023-08-28"), .0005)

    def test_timeout(self):
        self.p["quotes"][1:] = [None] * 11
        order = s.trade(self.p, self.days, 1)
        self.assertTrue(order["unresolved"])
        self.assertEqual(order["credit"], 0.)

    def test_group_weighting(self):
        self.assertEqual(s.daily([{"buy":"a","net":0}, {"buy":"a","net":.2},
                                  {"buy":"b","net":.3}], "net"), {"a":.1, "b":.3})


class Snapshot(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.days, cls.events = s.read()
        cls.results = json.loads((s.HERE/"results.json").read_text())

    def test_screen_and_peers(self):
        for event in self.events:
            i = self.days.index(event["sub"])
            self.assertEqual(self.days[i-1], event["record"])
            self.assertLess(event["disclosed"], event["sub"])
            self.assertEqual(self.days[i+(event["rule"]=="E2")], event["buy"])
            paths = event["paths"]
            if paths:
                self.assertEqual(len(set(p["stock"] for p in paths)), 6)
                self.assertEqual(paths[0]["stock"], event["stock"])
                for p in paths:
                    self.assertGreaterEqual(p["factors"][1], 10_000_000)
                    if event["rule"] == "E2":
                        self.assertLess(p["factors"][2], 0)
                        self.assertGreater(p["factors"][4], 1)

    def test_cash_ledger_and_hac(self):
        for rule in s.HOLD:
            results = self.results[rule]
            orders = s.generate(self.days, self.events, rule)
            self.assertEqual(results["account"]["skipped"], 0)
            terminal = s.CAPITAL + sum(o["credit"]-o["debit"] for o in orders)
            self.assertAlmostEqual(terminal, results["account"]["ending"], places=6)
            returns = s.daily(orders, "net")
            mu = np.mean(list(returns.values()))
            z = np.array([returns.get(d, mu)-mu for d in self.days])
            # Bartlett variance is also the sum of squared, padded window totals / window size.
            se = np.linalg.norm(np.convolve(z, np.ones(11))) / len(returns) / np.sqrt(11)
            self.assertAlmostEqual(mu/se, results["cash"]["t"])

    def test_independent_fees(self):
        audit = audit408.run()
        self.assertEqual(sum(x["repricedTickets"] for x in audit.values()), 6924)
        self.assertEqual(audit, json.loads((s.HERE/"audit.json").read_text()))


if __name__ == "__main__":
    unittest.main()
