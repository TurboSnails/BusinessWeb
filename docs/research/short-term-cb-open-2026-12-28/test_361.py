"""Offline checks including exact enumeration of several toy allocation books."""

import itertools
import json
import math
import unittest

import risk361 as model
from audit361 import audit
from render361 import render
from risk361 import CENT, HERE, SCALE, loss_bound, payoff


def saved(name):
    return json.loads((HERE / name).read_text())


class Verification(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.data = model.load()
        cls.results = saved("results.json")

    def test_rounding(self):
        for values in [
            [-SCALE + 1, SCALE, -9 * CENT - 1],
            [SCALE // 2, -SCALE // 2, 2 * SCALE],
            [0, 0, 0],
        ]:
            counts = [[3, 2, 1], [1, 1, 1], [2, 1]]
            for fee in [0, 1]:
                loss = 0
                for hits in itertools.product(range(3), range(3), range(2)):
                    if (
                        sum(h * v for h, v in zip(hits, values, strict=True))
                        < 3 * SCALE * fee
                    ):
                        loss += math.prod(
                            m[h] / sum(m) for h, m in zip(hits, counts, strict=True)
                        )
                self.assertLessEqual(
                    loss_bound(values, counts, fee, True), loss + 1e-14
                )
                self.assertGreaterEqual(
                    loss_bound(values, counts, fee, False), loss - 1e-14
                )

    def test_strict_loss(self):
        for rounding in (True, False):
            self.assertEqual(loss_bound([0], [[2, 3]], 0, rounding), 0)
            self.assertEqual(loss_bound([SCALE], [[1, 3]], 1, rounding), 0.25)
            self.assertEqual(
                loss_bound([-SCALE, SCALE], [[1, 1], [1, 1]], 0, rounding), 0.25
            )

    def test_interest_and_cost(self):
        self.assertEqual(payoff(100000, 365), -2150 * CENT)
        self.assertEqual(payoff(100000, 365, 65), -2650 * CENT)
        self.assertLess(payoff(117020, 25), payoff(117020, 24))

    def test_source_disagreement(self):
        k = "2024-07-10"
        bar = [k, 110, 112, 113, 105, 120]
        src = {k: {"open": 110, "close": 112, "high": 113, "low": 104, "volume": 1200}}
        self.assertEqual(
            model.audit_day("test", k, {k: (110000, 112000, 1200)}, bar, src)["useLow"],
            104000,
        )
        with self.assertRaises(AssertionError):
            model.audit_day("test", k, {k: (110001, 112000, 1200)}, bar, src)

    def test_quotes(self):
        self.assertEqual(json.loads(json.dumps(self.data)), saved("prices.json"))
        for row in self.data:
            for day in row["days"]:
                self.assertEqual(day["low"], day["otherLow"])
                self.assertEqual(day["high"], day["otherHigh"])
            g = row["gain"]
            self.assertEqual(g["worst"], min(g["low"], g["late"]))
            self.assertLess(g["stress"], g["worst"])
            self.assertLessEqual(g["low"], g["open"])

    def test_all_groups(self):
        for key, group in self.results["groups"].items():
            self.assertEqual(group["all"]["n"], 117 if key == "large" else 359)
            for kind, m in group["all"]["modes"].items():
                self.assertAlmostEqual(
                    sum(
                        r["modes"][kind]["net"] for y, r in group.items() if y != "all"
                    ),
                    m["net"],
                    places=7,
                )
                self.assertLessEqual(m["loss"]["0"][1], m["loss"]["1"][1])
                self.assertLessEqual(m["loss"]["0"][1], m["hitLoss"] + 1e-12)

    def test_erased_proceeds(self):
        seq = self.results["outage"]
        self.assertGreater(seq[-2]["net"], 0)
        self.assertLessEqual(seq[-1]["net"], 0)
        self.assertEqual(len(seq), 6)

    def test_replay(self):
        self.assertEqual(model.run(self.data), self.results)

    def test_backward_recursion(self):
        self.assertEqual(audit(), saved("audit.json"))

    def test_artifacts(self):
        md, html = render()
        self.assertEqual((HERE / "RESULTS.md").read_text(), md)
        self.assertEqual((HERE / "viewer.html").read_text(), html)
        self.assertNotIn("__DATA__", html)
        self.assertNotIn("__YEAR__", md)


if __name__ == "__main__":
    unittest.main()
