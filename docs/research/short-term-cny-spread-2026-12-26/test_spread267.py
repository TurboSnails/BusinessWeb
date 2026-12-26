import json
import unittest
from decimal import Decimal as D

from check267 import signs
from spread267 import CAP, ROOT, account, drawdown, fee, leg, load, positions


class Tests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.bars, cls.days, cls.exp, cls.events, _ = load()

    def test_half_up(self):
        self.assertEqual(fee(10.25, 200), 80.21)
        self.assertEqual(fee(3500, 300, True), 450)

    def test_flip(self):
        self.assertEqual(signs([D(1), D(1), D(1)]), 0.125)
        self.assertEqual(signs([D(2), D(-2)]), 0.75)

    def test_reset(self):
        self.assertAlmostEqual(drawdown([100, 110, 88, 96]), -0.2)

    def test_days(self):
        for ev in self.events:
            ids = positions(self.days, self.exp, ev)
            i, c = ids["cny"]
            self.assertEqual(ids["before"], (i - 7, c))
            self.assertEqual(ids["after"], (i + 7, c))
            for label in ("june", "sept"):
                j, alt = ids[label]
                self.assertEqual(
                    self.days.index(self.exp[c]) - i, self.days.index(self.exp[alt]) - j
                )
        i, c = positions(self.days, self.exp, self.events[4])["cny"]
        self.assertEqual(self.days[i + 3], "20200203")

    def artificial(self):
        days = [str(j) for j in range(9)]
        tape = {
            d: {
                k: {
                    "open": 100 + int(d),
                    "close": 101 + int(d),
                    "high": 102 + int(d),
                    "low": 99 + int(d),
                    "settle": 101 + int(d),
                    "pre_settle": 100 + int(d),
                    "volume": 1000,
                }
                for k in ("IC", "IF")
            }
            for d in days
        }
        return tape, days

    def test_pair(self):
        bars, days = self.artificial()
        a, b = [leg(bars, days, 1, c, "open") for c in ("IC", "IF")]
        self.assertEqual(a["gross"], 1200)
        self.assertEqual(b["gross"], -1800)
        path = account(bars, days, [a, b], CAP)
        self.assertAlmostEqual(path[-1]["equity"], CAP + a["net"] + b["net"])
        self.assertEqual(path[-1]["margin"], 0)
        self.assertAlmostEqual(path[0]["margin"], 25500)
        self.assertLess(path[0]["stressFree"], path[0]["free"])
        with self.assertRaises(AssertionError):
            account(bars, days, [a, b], 500)

    def test_no_volume(self):
        bars, days = self.artificial()
        bars["0"]["IF"]["volume"] = 99
        with self.assertRaises(AssertionError):
            leg(bars, days, 1, "IF", "open")

    def test_gap(self):
        bars, days = self.artificial()
        bars["1"]["IF"].update(open=112, high=112)
        with self.assertRaises(AssertionError):
            leg(bars, days, 1, "IF", "open")

    def test_lag(self):
        bars, days = self.artificial()
        self.assertEqual(leg(bars, days, 1, "IC", "lateIC")["end"], "8")
        self.assertEqual(leg(bars, days, 1, "IF", "lateIC")["end"], "7")

    def test_identity(self):
        r = json.loads((ROOT / "results.json").read_text())
        for s in r["runs"]["open"]["rows"]:
            c = s["windows"]["cny"]
            self.assertAlmostEqual(sum(c["parts"].values()), s["net"])
            self.assertAlmostEqual(s["matched"] + c["parts"]["mismatch"], s["net"])
        audit = json.loads((ROOT / "audit.json").read_text())
        cash = audit["cash"]
        self.assertAlmostEqual(
            cash["book"]["onlyRepo"]["pnl"] + cash["increment"],
            cash["book"]["both"]["pnl"],
        )
        self.assertAlmostEqual(
            sum(z["increment"] for z in cash["calendar"].values()), cash["increment"]
        )


if __name__ == "__main__":
    unittest.main()
