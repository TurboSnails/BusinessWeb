import gzip
import json
import unittest
from decimal import ROUND_HALF_UP, Decimal

from cash287 import FILES, ROOT, futures, income, principal, read
from view287 import build


def interest(amount, rate, days):
    gross = Decimal(amount * rate * days) / 36500000
    return float(
        gross.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
        - Decimal(amount) / 100000
    )


class Cash(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        with gzip.open(ROOT / "daily.json.gz") as f:
            cls.books = json.load(f)
        with gzip.open(ROOT / "stress.json.gz") as f:
            cls.bad = json.load(f)
        cls.gc = {r["day"]: r for r in read("gc") if r["market"] == "H"}
        cls.e = json.loads(FILES["spread"].read_text())["runs"]["open"]["rows"]
        cls.allbooks = [*cls.books.values(), *[z["daily"] for z in cls.bad.values()]]

    def test_rounding(self):
        for n in [0, 1000, 100000, 877000, 1900000]:
            for r in [1, 3200, 1885, 3510]:
                for s in [1, 3, 11]:
                    self.assertAlmostEqual(income(n, r, s), interest(n, r, s))

    def test_unit(self):
        self.assertEqual(principal("2022-05-13", 100999, 900000), 0)
        self.assertEqual(principal("2022-05-16", 100999, 900000), 99000)
        self.assertEqual(principal("2022-05-13", 101000, 900000), 100000)

    def test_opportunity_cost(self):
        for rows in self.allbooks:
            yesterday = [0] * 4
            for r in rows:
                a, b, c, d = yesterday
                self.assertAlmostEqual(r["D"], b + d + r["cb"] + r["fut"], 5)
                self.assertAlmostEqual(r["A"], a + c)
                self.assertAlmostEqual(r["D"] + r["A"], r["B"] + r["C"], 5)
                t = self.gc[r["day"]]
                yesterday = [
                    interest(p, int(t["close_rate"]), int(t["span"]))
                    for p in r["loans"]
                ]
            self.assertEqual(yesterday, [0] * 4)

    def test_transfer(self):
        for rows in self.allbooks:
            windows = [
                (
                    e["windows"]["cny"]["legs"][0]["start"],
                    e["windows"]["cny"]["legs"][0]["end"],
                )
                for e in self.e
            ]
            for r in rows:
                t = self.gc[r["day"]]
                blocked = any(
                    t["withdraw"].replace("-", "") >= i
                    and t["day"].replace("-", "") <= j
                    for i, j in windows
                )
                self.assertEqual(r["blocked"], blocked)
                if blocked:
                    self.assertEqual(r["loans"][3], 0)
                if t["withdraw"] > rows[-1]["day"]:
                    self.assertFalse(any(r["loans"]))

    def test_reservations(self):
        for rows in self.allbooks:
            for r in rows:
                amount = r["loans"][1]
                self.assertGreaterEqual(r["morning"] - r["reserved"] - amount, -0.00001)
                if amount:
                    self.assertGreaterEqual(
                        r["morning"] - r["reserved"] - amount, 999.99999
                    )

    def test_skip(self):
        days = [r["day"] for r in self.books["1%"]]
        for key in ("volumes", "preNotional"):
            ev = json.loads(json.dumps(self.e[-1]))
            leg = ev["windows"]["cny"]["legs"][0]
            if key == "volumes":
                leg[key][0] = 99
            else:
                leg[key] = 4000001
            rows, events = futures(days, [ev], 0)
            self.assertFalse(events[0]["taken"])
            self.assertEqual(len(rows), 9)
            self.assertFalse(any(r["fut"] for r in rows.values()))

    def test_adverse_cash(self):
        for b in self.bad.values():
            flow = {}
            for o in b["orders"]:
                if o["status"] != "fill":
                    continue
                for side, rate in [("buys", -1003), ("sales", 997)]:
                    for p in o[side]:
                        self.assertEqual(p["price"], p["bad"])
                        d = p["date"]
                        flow[d] = flow.get(d, 0) + p["bad"] * p["qty"] * rate
            cash = 10**12
            for d, c, m, n in b["nav"]:
                cash += flow.get(d, 0)
                self.assertEqual(cash, c)
                self.assertGreaterEqual(c, 0)
                self.assertEqual(c + m, n)

    def test_view(self):
        self.assertEqual(build(), (ROOT / "viewer.html").read_text())
