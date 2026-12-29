"""FIFO and entitlement examples plus a complete historical reconciliation."""
import json
from datetime import date, timedelta
import unittest

from audit393 import HERE, Bar, anniversary, audit, exits, fifo, tax


def d(s):
    return date.fromisoformat("2022-" + s)


class PositionTest(unittest.TestCase):
    def test_regulator_example(self):
        # Shenzhen CSRC investor bulletin. Only June's 5,000 shares remain.
        sold = fifo([(d("05-22"), 10000), (d("05-27"), 5000),
                     (d("06-19"), 5000), (d("06-24"), -15000)], 5000)
        self.assertEqual(sold, [(d("06-19"), 5000)])
        self.assertEqual(tax(sold, d("07-15"), d("07-16"), 2), 2000)

    def test_same_day_net_and_partial_sale(self):
        a, b, r = d("06-13"), d("06-14"), d("07-11")
        sold = fifo([(a, 1000), (b, 1000), (r, -1000), (r, 500)], 1000)
        self.assertEqual(sold, [(a, 500), (b, 500)])
        before = tax(sold, r, d("07-14"), .2933)
        after = tax(sold, r, d("07-15"), .2933)
        self.assertAlmostEqual(before-after, 14.665)

    def test_record_day_and_ex_day(self):
        r, x = d("07-11"), d("07-12")
        sold = fifo([(r, 500), (x, 500)], 1000)
        self.assertAlmostEqual(tax(sold, r, d("07-14"), .2933), 29.33)
        sold = fifo([(d("06-13"), 1000), (r, -1000), (x, 1000)], 1000)
        self.assertEqual(tax(sold, r, d("07-14"), .2933), 0)

    def test_oversell(self):
        with self.assertRaises(ValueError):
            fifo([(d("07-11"), -1), (d("07-12"), 1000)], 100)
        with self.assertRaises(ValueError):
            fifo([(d("07-11"), 100)], 200)

    def test_short_month(self):
        self.assertEqual(anniversary(d("01-31")), d("02-28"))
        self.assertEqual(anniversary(date(2020, 1, 31)), date(2020, 2, 29))
        sold = [(d("01-31"), 1000)]
        self.assertEqual(tax(sold, d("02-04"), d("02-28"), .5), 100)
        self.assertEqual(tax(sold, d("02-04"), d("03-01"), .5), 50)


class ExitTest(unittest.TestCase):
    def setUp(self):
        self.days = [d("07-13")+timedelta(days=i) for i in range(4)]
        self.bars = {day:Bar(10, 10, 10, True, False, .0005) for day in self.days}
        self.down = Bar(9, 10, 10, True, False, .0005)

    def test_blocked_early_sale(self):
        self.bars[self.days[1]] = self.down
        x = exits("601398", self.days, self.bars, {})
        self.assertEqual(x.first, x.late)
        self.assertEqual(x.pair([(d("06-14"), 1000)], d("07-11"), .5)["net"], 0)

    def test_unmatched_late_sale_and_rights_break(self):
        self.assertTrue(exits("601398", self.days, self.bars,
                              {("601398", self.days[2]): True}).bad)
        self.bars[self.days[2]] = self.bars[self.days[3]] = self.down
        x = exits("601398", self.days, self.bars, {})
        pair = x.pair([(d("06-14"), 1000)], d("07-11"), .5)
        self.assertTrue(x.bad)
        self.assertLess(pair["net"], -9800)
        self.assertEqual(pair["tax"], 0)

    def test_frozen_history(self):
        r = audit()
        self.assertLess(r["maxErrorBp"], 1e-8)
        self.assertEqual(r["cases"]["original"]["n"], 17259)
        self.assertEqual(r["cases"]["single"], r["cases"]["1000"])
        self.assertEqual(r["cases"]["2000"]["saved"], 0)
        self.assertEqual(r["cases"]["0"]["saved"], 0)
        self.assertAlmostEqual(r["cases"]["1000"]["tax"], 2*r["cases"]["500"]["tax"])
        original = json.loads((HERE/"results.json").read_text())
        for key, case in r["cases"].items():
            for field in ("tax", "net", "stress", "p05", "negative"):
                self.assertAlmostEqual(original["cases"][key][field], case[field], places=8)


if __name__ == "__main__":
    unittest.main()
