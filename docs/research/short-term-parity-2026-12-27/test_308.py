import unittest

from source308 import load, read
from study308 import describe, gap, prepare, simulate, ticket


class TestParity(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.rows = load("events.json.gz")
        cls.stats = load("results.json")
        cls.audit = load("audit.json")

    def test_ticket(self):
        self.assertEqual(ticket(3020, 3000, 1, True), 3040)
        self.assertEqual(ticket(2960, 3000, -1, True), 2960)
        self.assertIsNone(ticket(2960, 3000, -1, True, strict=True))
        self.assertIsNone(ticket(3060, 3000, 1, True))
        self.assertIsNone(ticket(40, 40, -1, False))

    def test_complete(self):
        for r in self.rows:
            for k in "AB":
                z = r[k]
                if z["n"] == 3:
                    self.assertEqual(
                        z["gross"], r["m"] * r["sign"] * gap(z["fills"], r["strike"])
                    )

    def test_constant(self):
        r = self.rows[0]
        x = simulate(dict(r, sign=0), False)
        self.assertEqual((x["net"], x["n"]), (0, 0))
        x.update(double=0, strict=0, average=0)
        z = describe([dict(q, B=x) for q in self.rows if q["key"] == "IOW"], "B")
        self.assertIsNone(z["t"])
        self.assertEqual(z["p"], 1)

    def test_no_hindsight(self):
        r = next(
            x for x in self.rows if x["entry"] == "2026-07-13" and x["key"] == "MOW"
        )
        chain = read("chains.json.gz")[r["ym"]]
        chain[r["entry"]][r["ids"][0]][0] += 0.2
        z = prepare(r["key"], r["ym"], list(chain), r["ids"], chain)
        for k in ["sign", "prev", "gate", "spread", "eligible"]:
            self.assertEqual(z[k], r[k])

    def test_unhedged(self):
        r = next(
            x for x in self.rows if x["entry"] == "2026-07-13" and x["key"] == "MOW"
        )
        self.assertEqual(r["B"]["fills"], [813740, None, None])
        self.assertEqual(r["B"]["net"], -17520818)
        self.assertEqual(r["A"]["net"], 568382)

    def test_signal_and_fill(self):
        b = [r["B"] for r in self.rows if r["B"]["sent"]]
        self.assertEqual(len(b), 60)
        self.assertEqual(sum(z["n"] == 3 for z in b), 1)
        self.assertEqual(
            sum(bool(z["unreachable"]) for z in load("bounds.json.gz")), 29
        )
        self.assertEqual(self.audit["records"], 3754)

    def test_summary(self):
        self.assertEqual(len(self.stats), 12)
        for s in self.stats.values():
            self.assertAlmostEqual(s["net"], s["broken"] + s["complete"])
            self.assertAlmostEqual(s["net"], s["mean"] * s["months"])
            self.assertFalse(s["watch"])
            self.assertEqual(s["holm"], 1)

    def test_threshold(self):
        r = next(x for x in self.rows if x["B"]["n"] == 3)
        self.assertEqual(r["ym"], "2003")
        self.assertEqual(r["B"]["net"], 845790)
        self.assertFalse(
            simulate(dict(r, gate=abs(r["spread"]) * r["m"]), True)["sent"]
        )
