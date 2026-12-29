"""Independent cash checks. Run with python -B -m unittest -v test_401."""
import hashlib
import itertools
import json
import unittest
from collections import defaultdict

import numpy as np

import reserve401 as study


def tiny(code, pay, listing, price, max_lots):
    return study.Issue(code, "0", pay, listing, study.net(price),
                       str(int(listing) + 1), study.net(price) - 1,
                       (1,) * (max_lots + 1))


def sparse(issues, paths):
    draws = {}
    for row, counts in zip(issues, zip(*paths)):
        ix = np.flatnonzero(counts)
        draws[row.code] = ix, np.asarray(counts)[ix]
    return draws


def direct(issues, signs, mode):
    # Evaluate each household separately, taking an independent snapshot at each pay date.
    payments = defaultdict(int)
    receipts = defaultdict(int)
    for issue, sign in zip(issues, signs):
        if sign:
            day, proceeds = issue.sale(mode)
            payments[issue.pay] += study.LOT * sign
            receipts[day] += proceeds * sign
    return max([0] + [
        sum(v for d, v in payments.items() if d <= cutoff)
        - sum(v for d, v in receipts.items() if d < cutoff)
        for cutoff in payments
    ])


class CashTest(unittest.TestCase):
    def test_face_sale_still_has_cost(self):
        self.assertEqual(study.net("100.000"), 998_500_000)
        batch = [tiny("A", "1", "2", "100", 1), tiny("B", "3", "4", "110", 3)]
        wins = sparse(batch, [(1, 3)])
        peak, first = study.replay(batch, wins, 1, "open")
        self.assertEqual(first, {"3": {"count": 1, "meanGap": 1.5}})
        self.assertEqual(peak[0], study.MAIN + 1_500_000)
        self.assertFalse(study.replay(batch, wins, 1, "principal")[1])

    def test_same_day_combined_payments_before_sale(self):
        batch = [tiny("A", "1", "2", "120", 2), tiny("B", "2", "3", "95", 2),
                 tiny("C", "2", "4", "98", 1)]
        wins = sparse(batch, [(2, 2, 1), (1, 2, 0), (2, 1, 1), (0, 0, 0)])
        peak, first = study.replay(batch, wins, 4, "open")
        self.assertEqual(first, {"2": {"count": 2, "meanGap": 1500.0}})
        self.assertEqual(peak.tolist(), [5 * study.LOT, study.MAIN, 4 * study.LOT, 0])

    def test_exhaustive_bounds_and_credit(self):
        batch = [tiny("A", "1", "2", "95", 2), tiny("B", "1", "3", "125", 1),
                 tiny("C", "4", "6", "100", 3), tiny("D", "5", "7", "99", 2)]
        paths = list(itertools.product(*(range(len(r.weights)) for r in batch)))
        wins = sparse(batch, paths)
        for mode in study.MODES:
            simulated = study.replay(batch, wins, len(paths), mode)[0]
            oracle = [direct(batch, p, mode) for p in paths]
            self.assertEqual(simulated.tolist(), oracle)
            self.assertEqual(max(oracle) / study.SCALE, study.upper(batch, mode)["total"])
        self.assertEqual(study.upper(batch, "open")["total"], 5102.85)


class DataTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.issues, cls.broad = study.read_inputs()
        cls.results = json.loads((study.HERE / "results.json").read_text())

    def test_sample_against_individual_accounts(self):
        n = 1000
        draws = study.sample(self.issues, n, 100)
        matrix = np.zeros((n, len(self.issues)), dtype=int)
        for j, row in enumerate(self.issues):
            index, lots = draws[row.code]
            matrix[index, j] = lots
        for mode in study.MODES:
            actual, _ = study.replay(self.issues, draws, n, mode)
            expected = [direct(self.issues, p, mode) for p in matrix.tolist()]
            self.assertEqual(actual.tolist(), expected)

    def test_exact_reference_and_path_partitions(self):
        full = self.results["full"]
        self.assertEqual(full["payDays"], 264)
        study.check_reference(full["principal"])
        for scope in [full, *self.results["annual"].values()]:
            for mode in study.MODES:
                results = scope[mode]
                self.assertEqual(sum(entry["count"] for entry in results["firstAt3000"].values()),
                                 results["limits"][2]["breaches"])
                for a, b in zip(scope["principal"]["limits"], results["limits"]):
                    self.assertAlmostEqual(b["risk"], a["risk"] + b["new"] - b["avoided"])
        for path in study.FILES:
            sha = hashlib.sha256(path.read_bytes()).hexdigest()
            name = str(path.relative_to(study.HERE.parent))
            self.assertEqual(sha, self.results["metadata"]["sourceSha256"][name])

    def test_early_published_rates_and_peak(self):
        proof = json.loads((study.FILES[-1].parent / "proof.json").read_text())
        early = [r for r in self.broad if r["sub"].startswith("2018")]
        for r in early:
            notice = proof[r["code"]]
            self.assertTrue(notice["payOK"] and notice["subOK"] and notice["cap"])
            self.assertEqual(notice["pay"], r["pay"])
            (rate,) = {v for item in notice["notices"] for v in item["values"]}
            self.assertAlmostEqual(float(rate) * 10, float(r["hands"]))
        for label, rows in [("2018", early), ("full", self.broad)]:
            # Start from the marked-to-cash snapshot at each candidate date.
            def snapshot(d):
                return sum(
                    float(r["hands"]) * (1000 if r["listing"] >= d else
                                         1000 - float(r["opening"]) * 10 * 0.9985)
                    for r in rows if r["pay"] <= d
                )
            value, date = max((snapshot(day), day) for day in {r["pay"] for r in rows})
            actual = self.results["lowerBound"][label]
            self.assertEqual(date, actual["date"])
            self.assertAlmostEqual(value, actual["bound"], places=6)


if __name__ == "__main__":
    unittest.main()
