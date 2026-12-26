import unittest
from collections import defaultdict
from statistics import mean

from select254 import DS, HERE, IX, calendar, load, read, terms
from trade254 import book, trade


class CouponTests(unittest.TestCase):
    def setUp(self):
        self.i = IX["2024-05-06"]
        self.q = {DS[j]: [100, 100, 10000] for j in range(self.i - 1, self.i + 20)}

    def test_contract(self):
        self.assertEqual(
            terms("不超过3.0%,利率分别为:0.8%、1.3%、1.8%、2.3%和2.3%。"),
            [0.8, 1.3, 1.8, 2.3, 2.3],
        )
        self.assertFalse(terms("不超过3.0%"))

    def test_price_drop(self):
        self.q[DS[self.i + 1]][0] = 98
        t = trade(self.q, self.i, 1, 0, self.i + 1, 2)
        self.assertAlmostEqual(t["price_only"], -0.02)
        self.assertEqual(t["gross"], 0)
        self.assertAlmostEqual(t["after_tax"], -0.004)
        self.assertAlmostEqual(t["net"], (98 * 0.9985 + 1.6) / 100.15 - 1)

    def test_no_interest_if_late(self):
        t = trade(self.q, self.i, 1, 1, self.i + 1, 2)
        self.assertEqual(t["interest"], 0)
        self.assertEqual(t["cap"], 105)
        self.assertAlmostEqual(t["gap"], 100 / 98 - 1)

    def test_adjusted_cap(self):
        self.q[DS[self.i]][0] = 103
        t = trade(self.q, self.i, 5, 0, self.i, 2)
        self.assertEqual(t["cap"], 102.9)
        self.assertEqual(t["status"], "limit")
        self.assertEqual(t["interest"], 0)
        self.assertEqual(t["net"], 0)

    def test_ex_lower_limit(self):
        self.q[DS[self.i + 1]][0] = 78.4
        t = trade(self.q, self.i, 1, 0, self.i + 1, 2)
        self.assertEqual(t["delay"], 1)
        self.assertEqual(t["interest"], 2)
        self.q[DS[self.i + 1]][0] = 78.401
        self.assertEqual(trade(self.q, self.i, 1, 0, self.i + 1, 2)["delay"], 0)

    def test_receivable_not_spendable(self):
        ex = DS[self.i + 1]
        t = trade(self.q, self.i, 1, 0, self.i + 1, 2)
        b = book([{"code": "k", "size": 10, "id": "a", "ex": ex, "primary": {"k": t}}])
        credit = b["orders"][0]["qty"] * 1.6
        byday = {r[0]: r for r in b["daily"]}
        self.assertEqual(byday[ex][3], credit)
        self.assertEqual(byday[DS[self.i + 5]][3], credit)
        self.assertAlmostEqual(byday[DS[self.i + 6]][1], byday[ex][1] + credit)
        self.assertEqual(byday[DS[self.i + 6]][3], 0)
        self.assertAlmostEqual(byday[ex][-1], byday[DS[self.i + 6]][-1])

    def test_frozen_rows(self):
        forbidden = defaultdict(set)
        for c in calendar():
            for i in range(IX[c["ex"]] - 16, IX[c["ex"]] + 1):
                forbidden[i].add(c["code"])
        seen = set()
        for r in load("selection.csv"):
            key = (r["id"], r["entry"])
            self.assertNotIn(key, seen)
            seen.add(key)
            self.assertLessEqual(r["day"], DS[IX[r["ex"]] - 2])
            self.assertEqual(IX[r["ex"]] - IX[r["entry"]], int(r["rules"][0] == "C"))
            self.assertEqual(len(r["rules"]) == 2, float(r["coupon"]) >= 1)
            if r["status"] != "ok":
                continue
            for g in "AB":
                u = set(r[g].split())
                self.assertEqual(len(u), 5)
                self.assertFalse(u & forbidden[IX[r["entry"]]])


class ResultsTests(unittest.TestCase):
    def test_means(self):
        orders = read(HERE / "orders.json.gz")
        results = read(HERE / "results.json")
        for k, v in results.items():
            daily = defaultdict(list)
            for r in orders:
                if r["rule"] != k:
                    continue
                p = r["primary"]
                t = p[r["code"]]
                self.assertEqual(r["late"][r["code"]]["interest"], 0)
                earn = 0
                if "buy" in t:
                    self.assertEqual(t["interest"] > 0, k in "CH")
                    earn = (t["sell"] * 0.9985 + t["interest"] * 0.8) / (
                        t["buy"] * 1.0015
                    ) - 1
                diffs = [
                    earn
                    - mean(
                        p[u]["sell"] / p[u]["buy"] - 1 if "buy" in p[u] else 0
                        for u in r[g]
                    )
                    for g in "AB"
                ]
                daily[t["entry"]].append([earn, *diffs])
            self.assertEqual(len(daily), v["days"])
            for i, mu in enumerate([v["net"], v["A"]["diff"], v["B"]["diff"]]):
                self.assertAlmostEqual(
                    mean(mean(row[i] for row in day) for day in daily.values()), mu
                )

    def test_accounts(self):
        for k, sets in read(HERE / "accounts.json.gz").items():
            for mode, b in sets.items():
                self.assertAlmostEqual(
                    1e6 + sum(t["pnl"] for t in b["orders"]), b["daily"][-1][-1]
                )
                self.assertTrue(all(r[1] >= 0 and r[3] > -1e-6 for r in b["daily"]))
                self.assertEqual(
                    any(x["coupon_net"] > 0 for x in b["orders"]),
                    mode != "late" and k in "CH",
                )
