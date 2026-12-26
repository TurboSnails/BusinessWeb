import unittest
from types import SimpleNamespace as Bar

import check269
import roll269 as r


def leg(px):
    return Bar(
        open=px,
        pre_settle=100,
        volume=100,
        turnover=px * 3,
        close=px,
        settle=px,
        high=px + 1,
        low=px - 1,
        day="d",
        oi=50,
        code="IF",
    )


def pairs():
    return [(leg(100), leg(100)) for i in range(11)]


class Checks(unittest.TestCase):
    def test_year(self):
        self.assertEqual(r.nextmonth("2512"), "2601")
        self.assertEqual(r.nextmonth("2609"), "2610")

    def test_first(self):
        self.assertEqual(r.signal("B", [0, 1, -1, 2, 0, 0, 0, 0, 0, 0, 0]), 2)
        self.assertIsNone(r.signal("B", [1] * 11))
        self.assertIsNone(r.signal("B", [-1] * 6 + [0] * 5))

    def test_cutoff(self):
        self.assertEqual(r.signal("B", [0] * 7 + [1] * 4), 8)
        self.assertIsNone(r.signal("B", [0] * 8 + [1] * 3))

    def test_cost(self):
        self.assertEqual(r.fee(100.5, 300), 123.02)
        self.assertEqual(r.fee(100.4, 200), 82.01)

    def test_short_roll(self):
        a = (leg(101), leg(100))
        b = (leg(103), leg(100))
        for sign in [-1, 1]:
            q = r.payoff(a, b, sign, 300, "open")
            self.assertEqual(q["gross"], 600 * sign)
            self.assertAlmostEqual(q["roll"] - q["net"], 2 * q["exitFee"])
            self.assertAlmostEqual(q["roll"] - q["rollAdverse"], 240)
            self.assertAlmostEqual(q["double"], 2 * q["net"] - q["gross"])

    def test_limit(self):
        self.assertTrue(r.unavailable([leg(109.5)]))
        self.assertTrue(r.unavailable([leg(90.5)]))
        self.assertFalse(r.unavailable([leg(90.6)]))

    def test_book(self):
        tape = pairs()

        def trade(cash=r.CAP):
            return r.row("IF", "A", "2210", tape, cash)

        self.assertEqual(trade()["account"], r.CAP - 492)
        self.assertEqual(trade(29999)["status"], "reserve")
        tape[9][1].open = 110
        self.assertEqual(trade()["status"], "unverified")
        tape[1][1].volume = 0
        self.assertEqual(trade()["status"], "entry")
        tape[0][0].volume = 99
        self.assertEqual(trade()["status"], "thin")

    def test_idle(self):
        event = r.row("IF", "B", "2210", pairs(), r.CAP)
        self.assertEqual(event["status"], "idle")
        self.assertEqual(event["account"], r.CAP)

    def test_holm(self):
        self.assertEqual(
            r.holm({"x": 0.01, "y": 0.011, "z": 0.4}), {"x": 0.03, "y": 0.03, "z": 0.4}
        )

    def test_replication(self):
        self.assertEqual(sum(q["months"] for q in check269.verify().values()), 686)


if __name__ == "__main__":
    unittest.main()
