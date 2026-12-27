import gzip
import json
import unittest
from datetime import date

from check288 import break_even
from run288 import (
    ROOT,
    account,
    conditions,
    holm,
    make_panel,
    net,
    releases,
    sample_blocks,
)
from view288 import build


class TestStudy(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.result = json.loads((ROOT / "results.json").read_bytes())["rules"]
        cls.audit = json.loads((ROOT / "audit.json").read_bytes())["rules"]
        with gzip.open(ROOT / "trades.json.gz") as f:
            cls.books = json.load(f)
        cls.events, _ = releases()

    def test_both_fees(self):
        for cost in (0, 1, 5, 10):
            for ratio in (0.5, 0.89, 1, 1.05, 2):
                expected = ratio * (10000 - cost) / (10000 + cost)
                self.assertAlmostEqual(
                    1 + net((ratio - 1) * 10000, cost) / 10000, expected
                )
                g = (ratio - 1) * 10000
                self.assertAlmostEqual(net(g, break_even(g)), 0)

    def test_release_intersection(self):
        self.assertNotIn("2020-05-11", self.events["jobs"])
        self.assertIn("2025-11-20", self.events["jobs"])
        self.assertNotIn("2024-02-09", self.events["cpi"])
        self.assertIn("2025-10-24", self.events["cpi"])
        self.assertFalse(set(self.events["jobs"]) & set(self.events["cpi"]))
        self.assertNotIn("2026-04-03", [r["d"] for r in self.books["jobs-SPY-day"]])

    def test_calendar_and_sign(self):
        panel = make_panel()
        for k, b in self.books.items():
            event, s, mode = k.split("-")
            for r in b:
                d = r["d"]
                self.assertIn(d, self.events[event])
                self.assertTrue(conditions(panel[d], s, mode))
                self.assertEqual(r["sell"], d if mode == "day" else panel[d]["next"])
                for c in r["control"]:
                    delta = abs((date.fromisoformat(c) - date.fromisoformat(d)).days)
                    self.assertTrue(0 < delta <= 91 and delta % 7 == 0)
                    self.assertNotIn(c, self.events["jobs"] | self.events["cpi"])
                    self.assertTrue(conditions(panel[c], s, mode))

    def test_flat_other_not_positive(self):
        r = {"next": "2025-01-03", "SPY": {"gap": 0.01}, "TLT": {"gap": 0}}
        self.assertTrue(conditions(r, "SPY", "solo"))
        self.assertFalse(conditions(r, "TLT", "solo"))
        self.assertFalse(conditions(r, "SPY", "both"))

    def test_blocks(self):
        blocks = sample_blocks()
        self.assertEqual(blocks.shape, (19999, 287))
        self.assertTrue((((blocks[:, 6::7] - blocks[:, 0::7]) % 287) == 6).all())

    def test_holm(self):
        actual = holm({"b": 0.012, "d": 0.8, "a": 0.01, "c": 0.07})
        self.assertEqual(actual, {"a": 0.04, "b": 0.04, "c": 0.14, "d": 0.8})

    def test_account(self):
        with self.assertRaises(AssertionError):
            account([{"d": "2009-03-12", "sell": "2009-03-13", "net": 5}] * 2)
        for k, b in self.books.items():
            nav = 100
            for r in b:
                nav = nav * (1 + r["gross"] / 10000) * 0.9995 / 1.0005
            self.assertAlmostEqual(self.result[k]["ret"], nav / 100 - 1)

    def test_crosscheck(self):
        self.assertEqual(len(self.result), 14)
        for k, z in self.result.items():
            a = self.audit[k]
            self.assertAlmostEqual(z["diff"], a["mean"])
            self.assertAlmostEqual(z["se"], a["se"])
            self.assertEqual(z["trades"] - z["matched"], len(a["missing"]))
            if not k.endswith("day"):
                self.assertAlmostEqual(a["overnight"] + a["session"], z["gross"])
                self.assertAlmostEqual(
                    a["nightDelta"] + a["sessionDelta"], z["gross"] - z["base"]
                )

    def test_view(self):
        self.assertEqual(build(), (ROOT / "viewer.html").read_text())
