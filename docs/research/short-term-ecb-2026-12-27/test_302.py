"""Offline L-302 invariants, including the quote-window clock."""

import gzip
import json
import unittest
from datetime import date, datetime
from statistics import fmean

from audit302 import lead
from dates302 import HERE, clock, read_day
from spill302 import blocks, state, us


class Dates(unittest.TestCase):
    def test_not_us_month_first(self):
        self.assertEqual(read_day("07/03/2024"), "2024-03-07")
        self.assertEqual(read_day(datetime(2023, 10, 26)), "2023-10-26")

    def test_daylight(self):
        self.assertEqual(clock("2023-03-16", "open")["minutes"], -10)
        self.assertFalse(clock("2025-10-30", "open")["ready"])
        self.assertEqual(clock("2022-07-21", "open")["minutes"], 50)
        self.assertTrue(clock("2023-03-16", "close")["ready"])
        self.assertEqual(clock("2022-06-09", "open")["minutes"], 80)

    def test_archive(self):
        events = json.loads((HERE / "events.json").read_text())
        for g, rows in events.items():
            self.assertEqual(len(rows), 232)
            for k, r in rows.items():
                self.assertEqual(lead(date.fromisoformat(k), g), r["minutes"])
                self.assertEqual(clock(k, g)["ready"], r["ready"])

    def test_flat(self):
        self.assertEqual(state({"rate": None, "stock": 1.0}), "0+")
        self.assertEqual(state({"rate": 1e-12, "stock": -1}), "0-")
        self.assertEqual(state({"rate": -0.5, "stock": 0.3}), "-+")

    def test_blocks(self):
        idx = blocks()
        self.assertEqual(idx.shape, (19999, 274))
        self.assertEqual((idx.min(), idx.max()), (0, 273))


class Verification(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.a = json.loads((HERE / "audit.json").read_text())
        cls.stats = json.loads((HERE / "results.json").read_text())
        cls.records = json.loads(
            gzip.decompress((HERE / "trades.json.gz").read_bytes())
        )
        cls.dates = json.loads((HERE / "events.json").read_text())

    def test_pairs(self):
        self.assertEqual(len(self.records), 866)
        for r in self.records:
            self.assertFalse(set(r["Adates"]) & self.dates["open"].keys())
            self.assertLessEqual(set(r["Bdates"]), set(r["Adates"]))
            self.assertEqual("B" in r, len(r["Bdates"]) >= 3)
            if "B" not in r:
                self.assertEqual(
                    (r["d"], r["state"], r["asset"], r["stage"]),
                    ("2020-04-30", "+-", "TLT", "close"),
                )
            self.assertTrue(self.dates[r["stage"]][r["d"]]["ready"])
            self.assertEqual(r["d"] == r["sell"], r["stage"] == "open")

    def test_phases(self):
        self.assertEqual(len(self.a["ordered"]), 37)
        d = self.a["ordered"]
        self.assertEqual(sum(x["openState"] == "++" for x in d), 19)
        self.assertEqual(
            sum(sum(x.values()) for x in self.a["transition"].values()), 204
        )
        self.assertAlmostEqual(
            fmean(v["net"] for v in d), self.stats["rules"]["close_SPY_both_up"]["net"]
        )
        self.assertAlmostEqual(fmean(sorted(v["net"] for v in d)[:-5]), self.a["drop5"])
        self.assertLess(self.a["drop5"], 0)

    def test_ex_day(self):
        x = next(r for r in self.a["ordered"] if r["date"] == "2023-06-15")
        s = us.load("SPY")
        a, b = s["rows"][x["exit"]][:2]
        div = dict(s["events"]["dividends"])[x["exit"]]
        self.assertGreater(div, 0)
        self.assertAlmostEqual(x["nextDay"], ((b + div) / (a + div) - 1) * 10000)
        self.assertAlmostEqual(
            x["net"], us.net(((b + div) / s["rows"][x["date"]][1] - 1) * 10000)
        )

    def test_releases(self):
        d = self.a["ordered"]
        self.assertEqual(sum("jobs" in v["exitNews"] for v in d), 15)
        self.assertEqual(sum("cpi" in v["exitNews"] for v in d), 2)
        self.assertAlmostEqual(
            fmean(v["net"] for v in d if not v["exitNews"]),
            self.a["macro"]["without"]["net"],
        )

    def test_gates(self):
        rules = self.stats["rules"]
        self.assertEqual(len(rules), 12)
        self.assertTrue(all(not r["watch"] and r["holm"] == 1 for r in rules.values()))
        self.assertEqual(
            [k for k, r in rules.items() if r["net"] > 0], ["close_SPY_both_up"]
        )
        self.assertLess(self.a["maxBpError"], 1e-7)


if __name__ == "__main__":
    unittest.main()
