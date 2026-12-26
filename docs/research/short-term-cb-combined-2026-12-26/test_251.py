import json
import unittest

from compare251 import LATE, MAIN
from replay251 import DAYS, DS, HERE, IX, delayed, run, variant


def ticket(k="113001", leg="M", start=0, sell=101.0, buy=100.0):
    row = {
        "uid": leg + k,
        "code": k,
        "leg": leg,
        "entry": DAYS[start],
        "size": 1,
        "cap": 100.0,
    }
    if buy:
        row.update(buy=buy, sell=sell, marks=[buy] * 5, end=DAYS[start + 5])
    return row


class TestReplay(unittest.TestCase):
    def test_no_replacement_after_miss(self):
        orders, _ = run([ticket(buy=None), ticket("113002")], DAYS[:6], "M", 15, 100000)
        self.assertEqual([t["status"] for t in orders], ["miss", "cash"])

    def test_no_discount_recycling(self):
        orders, _ = run([ticket(buy=80), ticket("113002")], DAYS[:6], "M", 15, 185000)
        self.assertEqual(orders[1]["status"], "cash")

    def test_same_bond(self):
        a = [ticket(leg="N"), ticket(), ticket(leg="R", start=5)]
        orders, _ = run(a, DAYS[:11], "NMR", 15)
        self.assertEqual(
            [t["status"] for t in orders], ["fill", "occupied", "occupied"]
        )

    def test_sale_proceeds(self):
        rows = [ticket(), ticket("113002", start=5), ticket("113003", start=6)]
        orders, nav = run(rows, DAYS[:12], "M", 15, 100000)
        self.assertEqual([t["status"] for t in orders], ["fill", "cash", "fill"])
        self.assertEqual(orders[0]["qty"], 990)
        self.assertAlmostEqual(
            nav[-1][3], 100000 + 1980 * (101 * 0.9985 - 100 * 1.0015)
        )

    def test_strict(self):
        a = ticket(leg="R")
        a["strict"] = {"entry": DAYS[1], "cap": 100, "status": "limit"}
        self.assertNotIn("buy", variant(a, True))
        self.assertIn("buy", variant(a, False))

    def test_delayed_price(self):
        j = IX["2024-01-05"]
        days = DS[j : j + 8]
        k = "113001"
        a = ticket(buy=None) | {"entry": days[0]}
        q = {k: {d: (101.0, 100.0, 20000) for d in DS[j - 1 : j + 8]}}
        c = {
            k: {
                days[0]: {"status": "ok", "price": 100.0},
                days[5]: {"status": "ok", "price": 80.0},
                days[6]: {"status": "labels"},
            }
        }
        r = delayed(a, q, c)
        self.assertEqual(r["buy"], 100.0)
        self.assertEqual(r["end"], days[6])
        self.assertEqual(r["sell"], 101.0)
        self.assertEqual(r["fallback"], [days[6]])
        c[k][days[0]]["price"] = 100.001
        self.assertNotIn("buy", delayed(a, q, c))

    def test_no_chasing(self):
        j = IX["2025-01-07"]
        k = "113001"
        a = ticket() | {"cap": 120.0, "entry": DS[j]}
        self.assertNotIn(
            "buy",
            delayed(
                a,
                {k: {DS[j - 1]: (100.0, 100.0, 10), DS[j]: (100.0, 100.0, 10)}},
                {k: {DS[j]: {"status": "ok", "price": 120.0}}},
            ),
        )

    def test_account_arithmetic(self):
        data = json.loads((HERE / "results.json").read_text())
        self.assertEqual(sum(len(t) for t in data.values()), 140)
        for case, group in data.items():
            for x in group.values():
                self.assertAlmostEqual(sum(x["by_year"].values()), x["pnl"])
                self.assertAlmostEqual(sum(x["by_leg"].values()), x["pnl"])
                self.assertEqual(sum(x["counts"].values()), x["n"])
                self.assertLessEqual(x["dd"], 0)
                self.assertLessEqual(x["invested"], 1)
                if case.endswith("clean"):
                    self.assertEqual(x["affected"], 0)

    def test_rolling(self):
        data = json.loads((HERE / "restarts.json").read_text())
        for k, n in [(MAIN, 67), (LATE, 26)]:
            rows = data[k]["paths"]
            self.assertEqual(len(rows), n)
            for r in rows:
                a, b = r["start"], r["until"]
                self.assertEqual(
                    (int(b[:4]) - int(a[:4])) * 12 + int(b[5:7]) - int(a[5:7]), 11
                )
                self.assertNotEqual(DS[IX[a] - 1][:7], a[:7])
                self.assertNotEqual(DS[IX[b] + 1][:7], b[:7])
