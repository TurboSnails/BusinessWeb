import json
import unittest

import numpy as np

from audit281 import cash
from match281 import HERE, amt, bp, choose, eligible, group, load, rate, record, times


class TestMatch(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        obj = load(HERE / "trades.json.gz")
        cls.orders = obj["orders"]
        cls.panel = obj["panel"]
        cls.result = json.loads((HERE / "results.json").read_text())["tests"]
        cls.audit = json.loads((HERE / "audit.json").read_text())

    def test_calendar(self):
        ds = ["2024-09-26", "2024-09-27", "2024-09-30", "2024-10-08", "2024-10-09"]
        self.assertEqual(times(ds, 0, 1), ("2024-09-27", "2024-09-30", 3))
        for n in (1, 2, 3):
            self.assertEqual(times(ds, 1, n), ("2024-09-30", "2024-10-08", 8))
        self.assertEqual(times(ds, 1, 4), ("2024-10-08", "2024-10-09", 9))
        self.assertEqual(times(ds, 2, 4), ("2024-10-08", "2024-10-09", 1))

    def test_rounding(self):
        for d in range(1, 13):
            for z in range(1, 15001, 17):
                self.assertEqual(
                    amt(z, d, 2), cash(f"{z // 1000}.{z % 1000:03d}", d, 2)
                )
        self.assertEqual(amt(1340, 1, 4), -33)
        self.assertAlmostEqual(bp(100, 1), 36.5)

    def test_bad_bar(self):
        d = "2025-01-01 11:30:00"
        self.assertFalse(group([[d, "1", "1", "1", "1", 0]]))
        self.assertFalse(group([[d, "2", "1", "1", "1", 10]]))
        with self.assertRaises(AssertionError):
            group([[d, "1", "1", "1", "1", v] for v in (0, 2)])
        self.assertEqual(rate("1.475"), 1475)
        with self.assertRaises(AssertionError):
            rate("1.5009")

    def test_ties(self):
        b = {2: {"signal": 1500, "span": 1}, 1: {"signal": 1500, "span": 1}}
        self.assertEqual(choose(b, "G"), 1)
        b[2]["signal"] += 365
        self.assertEqual(choose(b, "G"), 2)
        self.assertEqual(choose(b, "N"), 1)
        self.assertEqual(choose(b, "N", 50), 2)

    def test_no_future(self):
        for k, r in self.panel.items():
            for m in "HS":
                for v in "GN":
                    mutated = {
                        s: t | {"early": 9999 - int(s[1]), "late": 1}
                        for s, t in r.items()
                    }
                    a = record(mutated, m + v)
                    self.assertEqual(a["nom"], self.orders[m + v][k]["nom"])
                    self.assertEqual(a["u"], r[m + "1"]["u"])
                    if a["nom"] == 1:
                        self.assertTrue(
                            all(a[q] == 0 for q in ("slip", "delta", "gross"))
                        )

    def test_cash(self):
        for m in "HS":
            for n, r in self.audit[m]["cash"].items():
                key = m + n if n != "1" else m + "N"
                a = self.result[key]["nonoverlap"][0]
                self.assertEqual(r["noon"], a["strategy"])
                self.assertEqual(a["days"], 1498)
                if n != "1":
                    self.assertEqual(r["last"], a["reference"])
                    self.assertEqual(r["gross_diff"] - r["extra_fee"], r["net_diff"])
                for phase in self.result[key]["nonoverlap"]:
                    ts = [self.orders[key][day] for day in phase["dates"]]
                    self.assertEqual([z["u"] for z in ts[:-1]], phase["dates"][1:])

    def test_four_day_windows(self):
        phase = json.loads((HERE / "phase.json").read_text())
        for m, paths in phase.items():
            self.assertEqual(len(paths), 4)
            self.assertEqual(
                paths[0]["full"]["fen"], self.audit[m]["cash"]["4"]["late_diff"]
            )
            for path in paths:
                first = path["segments"][0]["d"]
                rolled = sum(
                    amt(v[m + "1"]["late"], v[m + "1"]["span"], 1)
                    for d, v in self.panel.items()
                    if d >= first
                )
                self.assertEqual(
                    path["full"]["fen"],
                    sum(self.orders[m + "4"][v["d"]]["q"] for v in path["segments"])
                    - rolled,
                )
                self.assertEqual(
                    path["trim"]["fen"],
                    path["full"]["fen"] - sum(t["delta"] for t in path["best"]),
                )

    def test_actual_day(self):
        t = self.orders["SG"]["2024-09-27"]
        self.assertEqual(
            (t["p"], t["q"], t["delta"], t["gross"]), (6605, 6662, -57, 43)
        )
        self.assertEqual(self.orders["S4"]["2026-09-30"]["p"], -40)
        self.assertEqual(self.orders["H4"]["2026-09-30"]["p"], -33)

    def test_joint(self):
        p = sorted((s["p"], k) for k, s in self.result.items())
        last = 0
        for i, (prob, k) in enumerate(p):
            s = self.result[k]
            last = min(1, max(last, prob * (10 - i)))
            self.assertEqual(last, s["holm"])
            self.assertEqual(eligible(k, s), k[1] in "23")
            self.assertFalse(eligible(k, s | {"bp": 4.999}))
            self.assertFalse(eligible(k, s | {"holm": 0.051}))

    def test_delayed(self):
        for k in ["H2", "S2", "H3", "S3", "H4", "S4"]:
            x = self.result[k]
            for j in (5, 15, 30):
                tag = "e" + str(j)
                v = [t for t in self.panel.values() if tag in t[k]]
                delta = [
                    cash(str(t[k][tag] / 1000), t[k]["span"], int(k[1]))
                    - cash(str(t[k]["l" + str(j)] / 1000), t[k]["span"], int(k[1]))
                    for t in v
                ]
                self.assertEqual(x["controls"][tag]["fen"], sum(delta))
                self.assertTrue(np.isfinite(x["controls"][tag]["bp"]))


if __name__ == "__main__":
    unittest.main()
