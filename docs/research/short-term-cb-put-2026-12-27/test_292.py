import unittest

import numpy as np

from audit292 import nearest
from run292 import DS, HERE, IX, crosses, dates, infer, load, near, screen, trade

# isort: split
from events209 import read


class Tests(unittest.TestCase):
    def test_nominal(self):
        self.assertTrue(near(105, 100))
        self.assertFalse(near(105.001, 100))
        self.assertFalse(near(105.178, 100.169))

    def test_before_start(self):
        chosen = load("selection.csv")
        self.assertEqual(len(chosen), 852)
        self.assertEqual(sum(z["status"] == "late" for z in chosen), 2)
        for r in chosen:
            self.assertEqual(DS[dates(r)[r["stage"]]], r["entry"])
            self.assertEqual(r["status"] == "late", r["available"] >= r["entry"])
            if r["status"] == "ok":
                self.assertLess(r["prev"], r["entry"])
                self.assertEqual(len(set(r["B"].split())), 5)
                self.assertNotIn(r["code"], r["B"].split())

    def test_roster(self):
        rows = load("windows.csv")
        self.assertEqual(len({(r["code"], r["end"]) for r in rows}), 426)
        self.assertTrue(all(r["id"] for r in load("coverage.csv")))
        corrections = [r for r in rows if r["corrected"]]
        self.assertEqual(len(corrections), 5)
        for z in corrections:
            self.assertLess(z["available"], z["start"])
        self.assertEqual(
            next(r["end"] for r in rows if r["corrected"] == "1218956398"), "2024-02-02"
        )

    def test_overlap(self):
        t = {"entry": "2024-08-19", "end": "2024-08-26", "buy": 100}
        self.assertTrue(crosses("2021-08-25", t))
        self.assertFalse(crosses("2021-08-18", t))
        self.assertFalse(crosses("2021-08-27", t))

    def test_ties(self):
        k = "113589"
        pool = {str(i): [100, 101, 5, 0] for i in range(110000, 110008)}
        pool[k] = [100, 101, 5, 0]
        a, b = nearest(pool, k)
        self.assertEqual(a, sorted(pool)[:5])
        self.assertEqual(a, b)

    def test_limit_and_delay(self):
        i = IX["2024-08-19"]
        q = {d: (100, 100, 10) for d in DS[i - 1 : i + 8]}
        q[DS[i + 5]] = (80, 80, 10)
        z = trade(q, i, 5)
        self.assertEqual(z["delay"], 1)
        q[DS[i]] = (105.001, 100, 10)
        self.assertEqual(trade(q, i, 5)["status"], "limit")
        q[DS[i]] = (105, 100, 10)
        self.assertEqual(trade(q, i, 5)["status"], "exit")
        self.assertEqual(
            trade({DS[i]: q[DS[i]], DS[i - 1]: q[DS[i - 1]]}, i, 5)["net"], -1
        )

    def test_hac(self):
        r = infer(
            [{"entry": "2020-01-05", "v": 1}, {"entry": "2020-02-18", "v": -1}], "v"
        )
        self.assertAlmostEqual(r["se"] ** 2, (2 - 2 * 0.75) / 4)
        self.assertTrue(np.isfinite(r["t"]))

    def test_rare_rule(self):
        stats = read(HERE / "results.json")["OUTnear"]
        self.assertFalse(screen(stats))
        audit = read(HERE / "audit.json")["OUTnear"]
        self.assertAlmostEqual(
            audit["exceptEvent"]["pnl"] + audit["event"][1], stats["account"]["after"]
        )
        self.assertEqual(audit["exceptEvent"]["n"], stats["n"] - 1)
