"""Offline cash, code coverage and probability regressions for L-362."""

import itertools
import json
import unittest
from unittest.mock import patch

import audit362
import ipo362 as ip
import numpy as np
from render362 import render


class Tests(unittest.TestCase):
    def test_small_books(self):
        for first in (0, 1):
            for w in (1, 3, 5):
                for wins in itertools.combinations(range(first, first + 8), 3):
                    counts = [
                        sum(a <= v < a + w for v in wins)
                        for a in range(first, first + 9 - w)
                    ]
                    expected = np.bincount(counts).tolist()
                    self.assertEqual(
                        ip.counts(first, first + 7, w, [str(v) for v in wins]), expected
                    )
                    self.assertEqual(
                        audit362.areas(8, w, np.array(wins) - first), expected
                    )

    def test_repeated_suffix(self):
        r = {"SECURITY_CODE": "688001", "ONLINE_VA_SHARES": 50, "ONLINE_ISSUE_NUM": 500}
        self.assertTrue(ip.valid(r, ["001"]))
        self.assertFalse(ip.valid(r, ["001", "001"]))
        self.assertFalse(ip.valid(r, ["01", "001"]))

    def test_gain(self):
        self.assertEqual(ip.gain(1000, 2, 365), -25)
        self.assertEqual(ip.gain(10000, 22, 0), 972.5)
        self.assertEqual(ip.gain(10000, 22, 0, 0.005), 945)

    def test_capital_and_overlap(self):
        pair = [
            {"code": "x", "face": 6000, "pay": "1", "listed": "3", "profit": 2},
            {"code": "y", "face": 6000, "pay": "3", "listed": "5", "profit": -3},
        ]
        draws = {
            "x": (np.array([0, 1]), np.array([1, 1])),
            "y": (np.array([0]), np.array([1])),
        }
        with patch.object(ip, "RUNS", 3):
            result = ip.account(pair, draws)
            self.assertEqual(result["extra"], 1 / 3)
            self.assertEqual(result["loss"], 2 / 3)
            self.assertEqual(result["lossFree"], 1 / 3)
            pair[1]["pay"] = "4"
            self.assertEqual(ip.account(pair, draws)["extra"], 0)

    def test_holm(self):
        self.assertEqual(
            ip.holm({"a": 0.01, "b": 0.02, "c": 0.022, "d": 0.8}),
            {"a": 0.04, "b": 0.06, "c": 0.06, "d": 0.8},
        )

    def test_coverage(self):
        rows = ip.read(ip.HERE / "issues.json.gz")
        self.assertEqual(len(rows), 1074)
        self.assertEqual(sum(r["board"] == "K" for r in rows), 562)
        for r in rows:
            self.assertLess(r["listed"], "2023-11-01")
            self.assertLessEqual(r["width"], 20)
            self.assertGreaterEqual(r["net"]["open"], r["net"]["low"])
        self.assertEqual(sum(len(x["masses"]) > 2 for x in rows), 62)

    def test_groups(self):
        data = ip.read(ip.HERE / "results.json.gz")
        self.assertEqual([k for k, r in data.items() if not r["failed"]], ["KA"])
        for g in data.values():
            self.assertEqual(g["n"], sum(a["n"] for a in g["years"].values()))
            self.assertAlmostEqual(g["net"]["free"] - g["net"]["open"], g["n"])
            self.assertAlmostEqual(g["late"], g["since"]["net"]["open"])
            self.assertLess(abs(g["net"]["open"] - g["start"]), 0.02)

    def test_audit(self):
        self.assertEqual(
            audit362.check(), json.loads((ip.HERE / "audit.json").read_text())
        )

    def test_replay(self):
        rows = ip.load()
        self.assertEqual(rows, ip.read(ip.HERE / "issues.json.gz"))
        self.assertEqual(ip.run(rows), ip.read(ip.HERE / "results.json.gz"))

    def test_render(self):
        report, chart = render()
        self.assertEqual((ip.HERE / "RESULTS.md").read_text(), report)
        self.assertEqual((ip.HERE / "viewer.html").read_text(), chart)
        self.assertNotIn("__DATA__", chart)


if __name__ == "__main__":
    unittest.main()
