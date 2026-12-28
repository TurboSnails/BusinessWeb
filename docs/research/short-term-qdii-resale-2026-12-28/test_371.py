import math
import unittest
from datetime import date, timedelta

from audit371 import compare_dates
from resale371 import explain, fixed, grade, simulate


def sample(n=14):
    return [
        {
            "day": str(date(2024, 12, 25) + timedelta(days=i)),
            "close": 2000 if i < 2 else 500,
            "split": 4 if i == 2 else 1,
            "warning": i == 3,
            "buy": 1,
            "sell": 1,
            "blocked": 0,
        }
        for i in range(n)
    ]


class TestResale(unittest.TestCase):
    def test_split(self):
        a, t, h, _ = simulate(sample(), fee=0)
        self.assertEqual(
            (h[0]["units"], h[2]["units"], t[0]["before"]), (50000, 200000, 200000)
        )
        self.assertEqual(a["edge"], 0)
        self.assertTrue(all(v["wealth"] == v["hold"] == 100000 for v in h))
        self.assertEqual(fixed(h)[0]["end"], 100000)

    def test_split_does_not_respend_tail(self):
        rows = sample()
        rows[0]["close"] = rows[1]["close"] = 2004
        for row in rows[2:]:
            row["close"] = 501
        _, _, h, _ = simulate(rows)
        self.assertEqual(h[2]["units"], h[0]["units"] * 4)
        self.assertEqual(h[0]["cash"], h[2]["cash"])
        self.assertEqual(h[0]["hold"], h[2]["hold"])

    def test_unsupported_split_between_legs(self):
        r = sample()
        r[6]["split"] = 4
        with self.assertRaises(AssertionError):
            simulate(r)

    def test_blocked(self):
        r = sample()
        r[4]["blocked"] = True
        self.assertEqual(simulate(r, strict=True)[0]["failed"], 1)
        self.assertEqual(simulate(r)[0]["done"], 1)

    def test_hold_cash_when_no_buy(self):
        r = sample(10)
        r[9]["buy"] = False
        a, t, _, _ = simulate(r)
        s, d = explain(t, {}, a)
        self.assertEqual((a["open"], a["done"], d), (1, 0, []))
        self.assertAlmostEqual(s["pending"], s["total"])

    def test_decompose(self):
        r = sample()
        r[9]["close"] = 450
        a, t, _, _ = simulate(r)
        s, _ = explain(t, {r[4]["day"]: 1, r[9]["day"]: 0.95}, a)
        self.assertEqual(s["matched"], 1)
        self.assertAlmostEqual(s["nav"], 100 * math.log(1 / 0.95))
        self.assertAlmostEqual(s["other"], 100 * math.log(0.95 / 0.9))
        self.assertAlmostEqual(
            s["total"], s["nav"] + s["other"] + s["fee"] + s["rounding"]
        )

    def test_missing_nav(self):
        r = sample()
        r[4]["close"] = 550
        a, t, _, _ = simulate(r)
        s, _ = explain(t, {r[4]["day"]: 1}, a)
        self.assertEqual(s["matched"], 0)
        self.assertAlmostEqual(s["missing"], 100 * math.log(1.1))

    def test_delayed_legs(self):
        r = sample()
        r[5]["close"] = 520
        r[10]["close"] = 490
        a, m, _, _ = simulate(r)
        b, d, _, _ = simulate(r, lag=2)
        q = compare_dates(m, d, {"main": a, "delay": b})
        self.assertEqual(q["common"], [r[3]["day"]])
        self.assertAlmostEqual(q["saleLog"], 100 * math.log(520 / 500))
        self.assertAlmostEqual(q["repurchaseLog"], 100 * math.log(500 / 490))
        self.assertAlmostEqual(q["netLog"], q["sameLog"] + q["idleLog"])

    def test_delayed_selection(self):
        r = sample(18)
        r[9]["warning"] = True
        a, m, _, _ = simulate(r)
        b, d, _, _ = simulate(r, lag=2)
        s = compare_dates(m, d, {"main": a, "delay": b})
        self.assertEqual((s["removed"], s["added"]), (1, 0))

    def test_no_early_history(self):
        main = {
            "done": 30,
            "open": 0,
            "edge": 100,
            "early": 0,
            "latePeriod": 1,
            "trim": 1,
            "omit": {"2025": 1},
        }
        out = {"x": {"cases": {"main": main}, "p": 0.001, "t": 3}}
        grade(out)
        self.assertFalse(out["x"]["watch"])


if __name__ == "__main__":
    unittest.main()
