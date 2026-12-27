import unittest
from datetime import date

from events286 import gap, leg, matched
from panel286 import choose, read

T = read("trades.json.gz")
P = read("panel.json.gz")
R = read("results.json")


class Tests(unittest.TestCase):
    def test_expiry(self):
        b = {
            "IF2201": [0] * 6 + [4000],
            "IF2202": [0] * 6 + [4000],
            "IO2201": {4000: {"C": True, "P": True}},
            "IO2202": {
                4050: {"C": True, "P": True},
                3950: {"C": True, "P": True},
                4000: {"C": True},
            },
        }
        self.assertEqual(choose(b, "IO", {"2201": 6, "2202": 30}, 1), ("2201", 4000, 1))
        self.assertEqual(choose(b, "IO", {"2201": 6, "2202": 30}, 2), ("2202", 3950, 2))

    def test_legs(self):
        a = [20, 22, 18, 100, 20]
        b = [25, 26, 24, 100, 25]
        self.assertEqual(leg(a, b, "main")["net"], 360)
        self.assertEqual(leg(a, b, "double")["net"], 220)
        self.assertEqual(leg(a, b, "adverse")["net"], 60)
        self.assertEqual(leg(a, [0.2, 0.2, 0.2, 1, 0.002], "main")["net"], -2070)
        self.assertEqual(leg([0, 0, 0, 0, 0], b, "main")["net"], 0)

    def test_tied_ranks(self):
        a = {i: (3, 0.1, 0.2) for i in range(31)}
        self.assertEqual(matched(15, list(a), a), [10, 20, 9, 21, 8])
        self.assertEqual(matched(15, [1, 2], a), [])

    def test_dates(self):
        t = read("calendar.json")
        self.assertEqual(sorted(t["2026"]["events"]["PMI"])[1], "2026-03-04")
        self.assertEqual(sorted(t["2022"]["events"]["PMI"])[1], "2022-03-01")
        self.assertEqual(
            len({d for r in t.values() for v in r["events"].values() for d in v}), 168
        )

    def test_no_overlap(self):
        for deals in T["events"].values():
            previous = ""
            for x in deals:
                self.assertLess(x["stamp"], x["S"])
                self.assertLess(previous, x["B"])
                self.assertLess(x["S"], x["B"])
                self.assertLess(x["B"], x["release"])
                self.assertLess(x["release"], x["E"])
                self.assertLessEqual(gap(x["B"], x["E"]), 5)
                self.assertGreaterEqual(x["days"], 5)
                self.assertEqual(
                    (date.fromisoformat(x["E"]) - date.fromisoformat(x["B"])).days,
                    gap(x["B"], x["E"]),
                )
                previous = x["E"]

    def test_peer_windows(self):
        days = {
            d
            for r in read("calendar.json").values()
            for v in r["events"].values()
            for d in v
        }
        for k, rows in T["events"].items():
            for x in rows:
                self.assertIn(len(set(x["controls"])), (0, 5))
                for j in x["controls"]:
                    p = T["others"][j]
                    self.assertEqual(j[:2], k[:2])
                    self.assertFalse(any(p["B"] <= d <= p["E"] for d in days))
                    self.assertEqual(p["h"], x["h"])
                    self.assertEqual(gap(p["B"], p["E"]), gap(x["B"], x["E"]))
                    self.assertLessEqual(abs(p["days"] - x["days"]), 5)
                    diff = abs(P["dates"].index(x["B"]) - P["dates"].index(p["B"]))
                    self.assertTrue(5 <= diff <= 252)

    def test_audit(self):
        z = read("cross.json")
        self.assertEqual(z, {"days": 236, "n": 1596, "missing": [], "diff": []})
        for k, r in read("audit.json").items():
            self.assertEqual(sum(u["pnl"] for u in r["legs"]), R[k]["account"]["pnl"])

    def test_totals(self):
        nav = read("nav.json.gz")
        self.assertEqual(sum(len(x) for x in T["events"].values()), 266)
        for k, r in R.items():
            self.assertFalse(r["observe"])
            self.assertEqual(r["complete"], r["n"])
            self.assertEqual(sum(r["legs"]), r["account"]["pnl"])
            self.assertAlmostEqual(
                list(nav[k].values())[-1] - 1000000, r["account"]["pnl"]
            )
            for x in T["events"][k]:
                self.assertAlmostEqual(
                    x["main"]["gross"], x["intrinsic"] + x["residual"]
                )
                self.assertAlmostEqual(
                    (x["main"]["gross"] - x["main"]["net"]) * 100 * x["ref"], 280
                )
