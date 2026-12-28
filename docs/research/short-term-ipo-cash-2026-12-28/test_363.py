"""Check all-width masses, precommitment, cash-flow dates, account results and artifacts."""

import json
import unittest
from datetime import date
from unittest.mock import patch

import cash363 as c
import render363 as view
from ipo362 import counts


def offer(k, sub, pay, listed, face=5000):
    return {
        "code": str(k),
        "sub": sub,
        "pay": pay,
        "listed": listed,
        "face": face,
        "op": 20,
        "low": 10,
        "width": 2,
        "rate": 0.001,
        "profit": 100,
        "net": {"open": -0.8},
        "days": (date.fromisoformat(listed) - date.fromisoformat(pay)).days,
    }


def run_small(seq, fund=5000, case="open", win=False):
    books = {
        r["code"]: [[1], [0, 1], [0, 0, 1]] if win else [[1], [1], [1]] for r in seq
    }
    with patch.object(c, "hac", return_value=(0, 1)):
        return c.simulate(seq, books, fund, case, runs=6)


class CashTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.rows = c.universe()
        cls.books = c.read("blocks", c.HERE)
        cls.out = c.read("results", c.HERE)
        cls.one = offer(1, "2020-01-01", "2020-01-03", "2020-01-08")

    def test_pay_release(self):
        two = offer(2, "2020-01-03", "2020-01-05", "2020-01-11")
        three = offer(3, "2020-01-04", "2020-01-06", "2020-01-13")
        x = run_small([self.one, two, three])
        self.assertEqual([r["noHitWidth"] for r in x["offers"]], [1, 0, 1])
        self.assertEqual(x["gross"], 0)
        self.assertAlmostEqual(x["mean"], -2 - 5000 * 0.02 * 12 / 365)
        self.assertEqual(x["lossFree"], 0)
        self.assertEqual(x["loss"], 1)

    def test_listing_release(self):
        two = offer(2, "2020-01-08", "2020-01-10", "2020-01-12")
        three = offer(3, "2020-01-09", "2020-01-11", "2020-01-15", 4500)
        x = run_small([self.one, two, three], win=True)
        self.assertEqual(x["attempts"], 2)
        self.assertEqual(x["offers"][1]["attempt"], 0)
        self.assertEqual(x["offers"][2]["units"], 2)
        self.assertEqual(x["gross"], 4975 + 2 * (9975 - 4500))

    def test_reversal(self):
        two = {**self.one, "code": "2", "face": 6000}
        self.assertEqual(run_small([self.one, two], 6000)["noHitPeak"], 5000)
        self.assertEqual(run_small([self.one, two], 6000, "reverse")["noHitPeak"], 6000)

    def test_too_little(self):
        x = run_small([self.one], 4999)
        self.assertEqual(x["attempts"], 0)
        self.assertEqual(x["zero"], 1)
        self.assertEqual(x["noHitPeak"], 0)
        self.assertAlmostEqual(x["gross"], 0)

    def test_fees(self):
        self.assertEqual(c.receipt(self.one, "double"), 995000)
        self.assertEqual(c.receipt({**self.one, "op": 1}, "open"), 49500)
        self.assertEqual(c.receipt({**self.one, "op": 10.02}, "open"), 501000 - 1253)

    def test_window_counts(self):
        self.assertEqual(
            c.areas(11, 2, [0, 1, 10]), counts(0, 10, 2, ["00", "01", "10"])
        )
        self.assertEqual(
            c.areas(8, 3, [0, 1, 2, 6, 7]), counts(0, 7, 3, ["0", "1", "2", "6", "7"])
        )
        for r in self.rows:
            books = self.books[r["code"]]
            self.assertEqual(books[-1], r["masses"])
            self.assertEqual(len(books), r["width"] + 1)
            for w, dist in enumerate(books[1:], 1):
                self.assertEqual(sum(dist), r["total"] - w + 1)

    def test_all_cases(self):
        for period, groups in self.out.items():
            for key, cases in groups.items():
                for v in cases.values():
                    self.assertAlmostEqual(
                        v["mean"], v["gross"] - v["attempts"] - v["drag"]
                    )
                    self.assertAlmostEqual(sum(v["monthly"].values()), v["mean"])
                    self.assertAlmostEqual(
                        v["baseline"], v["conditional"] + v["skipped"] + v["reduced"]
                    )
                    self.assertLessEqual(v["noHitPeak"], int(key))
                    self.assertEqual(v["n"], 562 if period == "all" else 182)
                self.assertEqual(len(cases["open"]["offers"]), cases["open"]["n"])
        self.assertTrue(all(x["open"]["failed"] for x in self.out["all"].values()))

    def test_replay(self):
        r = c.simulate(self.rows, self.books, 10000)
        stored = self.out["all"]["10000"]["open"]
        self.assertEqual(r, {k: stored[k] for k in r})

    def test_direct(self):
        data = json.loads((c.HERE / "audit.json").read_text())
        self.assertEqual(len(data["checks"]), 6)
        for row in data["checks"]:
            self.assertLess(row["z"], 2)
            self.assertLess(
                abs(
                    row["loss"]
                    - self.out[row["period"]][str(row["capital"])]["open"]["loss"]
                ),
                0.02,
            )

    def test_render(self):
        self.assertEqual(view.render(), (c.HERE / "RESULTS.md").read_text())
        self.assertEqual(view.chart(), (c.HERE / "viewer.html").read_text())
        self.assertNotIn("__DATA__", view.chart())


if __name__ == "__main__":
    unittest.main()
