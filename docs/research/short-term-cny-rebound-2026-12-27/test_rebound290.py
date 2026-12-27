import csv
import gzip
import json
import unittest
from datetime import date

import numpy as np

from audit290 import stress
from rebound290 import (
    BARS,
    HERE,
    ORIG,
    choose,
    contract_window,
    fit,
    load_indices,
    partition,
    window,
)
from span290 import comparison, gaps, matches


class Verification(unittest.TestCase):
    def test_ties_and_overlap(self):
        def point(i, market=0):
            return {
                "t": i,
                "market20": market,
                "spread20": 0,
                "vol20": 1,
                "x": 0,
                "y": 2,
                "drift": 1,
                "exposure": 0,
                "residual": 1,
            }

        pool = [point(i) for i in (12, 6, 5, 0)]
        pick = choose(point(100), pool)
        self.assertEqual([p["t"] for p in pick["peers"]], [0, 6, 12])
        self.assertNotIn("gap", choose(point(100), pool[1:]))
        self.assertTrue(choose(point(100, 5), pool)["full"])
        self.assertFalse(choose(point(100, 5.01), pool)["full"])

    def test_pre_event_fit(self):
        x = np.arange(66, dtype=float)
        y = x * 0.75 + 1
        self.assertRaises(AssertionError, fit, x[:59], y[:59])
        a = window(60, list(range(67)), x, y)
        self.assertAlmostEqual(a["beta"], 0.75)
        self.assertAlmostEqual(a["drift"], 6)
        x[60:] += 10
        y[60:] -= 10
        b = window(60, list(range(67)), x, y)
        for k in ["market20", "spread20", "vol20", "beta", "drift"]:
            self.assertEqual(a[k], b[k])
        self.assertAlmostEqual(b["residual"], -105)

    def test_cash_sign(self):
        r = partition(200, 300, 0.01, 0.02, 1.25, 0.001, 2)
        self.assertAlmostEqual(r["perPoint"], -0.5)
        self.assertAlmostEqual(r["amount"], -2)
        self.assertAlmostEqual(r["loading"], 1)
        self.assertAlmostEqual(r["residual"], -6.2)

    def test_missing_open(self):
        w = json.loads(ORIG.read_bytes())["runs"]["open"]["rows"][0]["windows"]["cny"]
        with gzip.open(BARS, "rt") as f:
            bars = {
                (r["day"], r["code"]): (float(r["open"]), float(r["volume"]))
                for r in csv.DictReader(f)
            }
        days = sorted({d for d, _ in bars})
        base = contract_window(w, bars, days)
        key = base["prev"][0], base["months"][1]
        del bars[key]
        broken = contract_window(w, bars, days)
        self.assertEqual(broken["missing"], [":".join(key)])
        self.assertEqual(broken["net"], base["net"])
        self.assertNotIn("beta", broken)

    def test_zero_or_opposite_sensitivity(self):
        def row(u):
            return {"residual": 2, "split": 0.3, "low": 1, "unit": u}

        self.assertIsNone(stress([row(0)])["uniformBound"])
        both = stress([row(-4), row(4)])
        self.assertIsNone(both["constant"])
        self.assertEqual(both["uniformBound"], 0.5)

    def test_span(self):
        cal = [date(2025, 1, i) for i in [1, 2, 3, 4, 12, 13, 14]]
        self.assertEqual(gaps(cal, 0), (13, 8))
        self.assertTrue(matches((13, 8), (15, 6), 2))
        self.assertFalse(matches((13, 8), (15, 5), 2))
        self.assertFalse(matches((13, 8), (14, 8), 0))
        empty = comparison(
            2025,
            {"start": cal[0], "t": 0},
            {"gap": {"y": 1, "residual": 1}},
            cal,
            [],
            2,
        )
        self.assertNotIn("residual", empty)

    def test_saved_matches(self):
        data = json.loads((HERE / "windows.json").read_bytes())
        _, _, _, _, skip = load_indices()
        self.assertEqual(len(data["years"]), 21)
        self.assertEqual(sum(len(z["windows"]) for z in data["futures"]), 55)
        for r in data["years"]:
            t = r["event"]["t"]
            for key in ["same", "earlier"]:
                times = sorted(p["t"] for p in r[key]["peers"])
                self.assertEqual(len(times), 3)
                self.assertTrue(min(np.diff(times)) >= 6)
                for i in times:
                    self.assertFalse(skip[i - 60 : i + 6].any())
                    if key == "earlier":
                        self.assertTrue(t - 251 <= i + 6 <= t)

    def test_saved_support(self):
        data = json.loads((HERE / "span.json").read_bytes())
        for key, n, m in [("2", 17, 2), ("0", 5, 1)]:
            rows = data[key]["rows"]
            self.assertEqual(sum("peer" in r for r in rows), n)
            self.assertEqual(sum(r.get("comparable", False) for r in rows), m)
            for r in rows:
                if "peer" in r:
                    self.assertTrue(matches(r["gap"], r["otherGap"], int(key)))
