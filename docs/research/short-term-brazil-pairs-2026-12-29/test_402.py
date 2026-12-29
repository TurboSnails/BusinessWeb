import unittest
from math import isclose
from statistics import fmean

from pairs402 import Bar, daily, evaluate, generate, moments, outcome, signal


def bar(name="a", c=100, amt=100_000_000, o=100):
    return Bar(name, o, max(o, c) + 1, min(o, c) - 1, c, amt)


class Execution(unittest.TestCase):
    def setUp(self):
        self.a = bar()
        self.b = bar("b", 101, 150_000_000)
        self.hist = [(self.a, self.b)] * 21

    def test_exact_one_point_and_prior_liquidity(self):
        self.assertEqual(signal(self.hist), ("E1", 0, 0.01))
        self.hist[-1] = (bar(amt=900_000_000), self.b)
        self.assertEqual(signal(self.hist), ("E1", 0, 0.01))
        self.hist[-1] = (bar(c=102), self.b)
        self.assertEqual(signal(self.hist), ("E2", 1, 0.01))
        self.hist[-1] = (bar(c=201, o=200), self.b)
        self.assertIsNone(signal(self.hist))

    def test_amount_and_tie(self):
        self.assertIsNone(signal([(bar(amt=99_999_999), self.b)] * 21))
        self.assertIsNone(signal([(bar(amt=self.b.amount), self.b)] * 21))

    def test_timing(self):
        row = evaluate(
            self.a,
            self.b,
            [bar(o=110, c=110), bar("b", 101, o=101)],
            [bar(c=120), bar("b", 95)],
        )
        self.assertAlmostEqual(row["gap"], 0.1)
        self.assertAlmostEqual(row["gross"], 0)
        self.assertAlmostEqual(row["delay"], 1.2 * 0.9985 / 1.0015 - 1 + 0.05)
        self.assertAlmostEqual(row["same"], 0)
        self.assertAlmostEqual(row["diff"], 0.9985 / 1.0015 - 1)

    def test_missing_and_exclusion(self):
        self.assertEqual(outcome(None), outcome(Bar("a", 100, 100, 100, 100, 0)))
        for op in [120, 80]:
            row = evaluate(self.a, self.b, [bar(o=op), None], [None, None])
            self.assertIsNone(row["gap"])
            self.assertEqual(row["otherFilled"], 0)
            self.assertLessEqual(row["net"], row["gross"])
            row = evaluate(self.a, self.b, [bar(o=op), self.b], [None, None])
            self.assertIsNone(row["gap"])

    def test_open_at_extreme_on_either_side(self):
        cap = Bar("b", 101, 101, 90, 93, 90)
        row = evaluate(self.a, self.b, [self.a, cap], [None, None])
        self.assertAlmostEqual(row["edge"], row["net"])
        self.assertNotEqual(row["diff"], row["edge"])

    def test_changed_id_and_multiple_listings(self):
        days = [str(i) for i in range(23)]
        one = {"test": {day: [[self.a], [self.b]] for day in days}}
        self.assertEqual(len(generate(days, {"test": {}}, one)[0]), 1)
        for val in ([], [bar("c")], [self.a, self.a]):
            one["test"]["10"][0] = val
            self.assertEqual(len(generate(days, {"test": {}}, one)[0]), 0)

    def test_hac(self):
        a = [i % 3 - 1.2 for i in range(45)]
        mu = fmean(a)
        var = sum(
            (x - mu) * (y - mu) * max(0, 1 - abs(i - j) / 21)
            for i, x in enumerate(a)
            for j, y in enumerate(a)
        )
        self.assertTrue(isclose(moments(a)[0], sum(a) / var**0.5))

    def test_day_weight(self):
        rows = []
        for i, k in enumerate(["d1", "d1", "d2"]):
            rows.append(
                dict(
                    day=k,
                    separation=0.01,
                    **evaluate(
                        self.a, self.b, [bar(c=i + 100), self.b], [self.a, self.b]
                    ),
                )
            )
        self.assertAlmostEqual(fmean(x["gross"] for x in daily(rows)), 0.0125)


if __name__ == "__main__":
    unittest.main()
