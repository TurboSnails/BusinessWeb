import itertools
import json
import unittest
from datetime import date
from statistics import mean

import numpy as np

from closed298 import HERE, blocks, events, group, holm, moves, net, read, subset


class Closed(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.raw = read(HERE / "matches.json.gz")
        cls.book = read(HERE / "trades.json.gz")
        cls.summary = json.loads((HERE / "results.json").read_text())["tests"]

    def test_dates(self):
        self.assertEqual(subset(["1", "2", "4"], "1", "3"), ["2"])
        self.assertEqual(subset(["1", "2", "4"], "2", "3"), [])
        self.assertEqual(len(self.raw), 1156)
        for r in self.raw:
            self.assertLess(r["day"], r["sell"])
            for x in r["matches"]:
                span = abs((date.fromisoformat(x) - date.fromisoformat(r["day"])).days)
                self.assertTrue(span <= 182 and span % 7 == 0 and span > 0)

    def test_dividend(self):
        z = {
            "bars": {"p": [100] * 6, "d": [98] * 6, "u": [95] * 6},
            "actions": {"dividends": {"d": 2, "u": 3}},
        }
        r = moves(z, "p", "d", "u")
        self.assertAlmostEqual(r["gap"], 0)
        self.assertAlmostEqual(r["night"], 0)
        self.assertAlmostEqual(net(0), -10 / 1.0005)

    def test_flags(self):
        rows = {
            "CN": {
                "2020-01-06": {"bucket": 1, "rel": -1, "closed": True, "valid": False}
            }
        }
        self.assertEqual(events(rows), [])
        self.assertEqual(len(events(rows, "calendar")), 1)

    def test_weight(self):
        for side in ("weak", "strong"):
            r = self.book["ALL_" + side]
            self.assertEqual(r, group(self.raw, side, "ALL"))
            multiday = next(x for x in r if len(x["members"]) > 2)
            self.assertAlmostEqual(
                multiday["gross"],
                mean(
                    x["night"]
                    for x in self.raw
                    if x["day"] == multiday["day"] and x["side"] == side
                ),
            )
            self.assertEqual(len(r), len({t["day"] for t in r}))

    def test_missing_control(self):
        z = [r for r in self.book["ALL_strong"] if "A" not in r]
        self.assertEqual(
            [(r["day"], r["members"]) for r in z], [("2015-10-05", ["CN"])]
        )
        self.assertIn("net", z[0])
        self.assertNotIn("B", z[0])

    def test_returns(self):
        for k, book in self.book.items():
            self.assertTrue(
                all(a["sell"] <= b["day"] for a, b in itertools.pairwise(book))
            )
            value = 100000 * np.prod([1 + r["net"] / 1e4 for r in book])
            self.assertAlmostEqual(self.summary[k]["account"]["balance"], value, 5)
            self.assertAlmostEqual(
                mean(x["net"] for x in book if "A" in x), self.summary[k]["net"]
            )

    def test_correction(self):
        self.assertEqual(len(self.summary), 16)
        self.assertEqual(
            holm({"a": 0.001, "b": 0.01, "c": 0.019}),
            {"a": 0.003, "b": 0.02, "c": 0.02},
        )
        self.assertTrue(
            all(x["holm"] == 1 and not x["watch"] for x in self.summary.values())
        )
        b = blocks()
        self.assertEqual(b.shape, (19999, 155))
        self.assertTrue((np.diff(b[:, :7], axis=1) % 155 == 1).all())

    def test_rechecks(self):
        other = json.loads((HERE / "other.json").read_text())
        self.assertEqual(other["changed"], 0)
        self.assertEqual(other["covered"], 464)
        audit = json.loads((HERE / "audit.json").read_text())
        self.assertFalse(audit["spyDiff"])
        self.assertEqual(audit["coverage"], len(self.raw))
        self.assertEqual(len(audit["comparison"]), 4)
        for k in ("weak", "strong"):
            g = [x["gross"] for x in self.book["ALL_" + k]]
            self.assertAlmostEqual(
                mean(sorted(g)[5:]), audit["diagnostics"][k]["drop5"]
            )


if __name__ == "__main__":
    unittest.main()
