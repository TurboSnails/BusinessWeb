"""Independent checks for per-account IPO exposures, using the frozen inputs."""
import itertools
import json
import math
import unittest
from hashlib import sha256

import numpy as np

import risk404 as study


def toy(code, offer, opening):
    face = 500 * offer
    return dict(code=code, p=[1/3]*3, price=offer, op=opening, face=face, meanLots=1,
                g={k: study.gain(face, 500 * opening, 10) for k in study.MODES})


class ExhaustiveChecks(unittest.TestCase):
    def setUp(self):
        self.issues = [toy("a", 20, 10), toy("b", 30, 30), toy("c", 5, 15), toy("d", 12, 25)]
        self.paths = list(itertools.product(range(3), repeat=4))

    def test_distribution_and_weighted_gains(self):
        probabilities, values = study.group_totals(self.issues, "open")
        counts = [min(3, np.count_nonzero(s)) for s in self.paths]
        outcome = [sum(r["g"]["open"] * k for r, k in zip(self.issues, signs))
                   / study.SCALE - 4 for signs in self.paths]
        for k in range(4):
            sample = [v for c, v in zip(counts, outcome) if c == k]
            self.assertAlmostEqual(probabilities[k], len(sample) / len(counts))
            self.assertAlmostEqual(values[k], sum(sample) / len(counts))
            if k == 1:
                one = study.single(self.issues, "open")
                self.assertAlmostEqual(one["loss"], sum(x < 0 for x in sample) / len(sample))
                self.assertAlmostEqual(one["multi"], .5)

    def test_joint_and_strict_threshold(self):
        # A at exactly 10,000 is not high. A double hit is. B opens flat but loses fees.
        bill = study.exact_bill(self.issues, 10000)
        self.assertAlmostEqual(bill["below"], 1/3)
        self.assertAlmostEqual(bill["negative"], 1 - (2/3) * (1/3))
        self.assertAlmostEqual(bill["prob"], 1 - (2/3) * (1/3) * (2/3))

    def test_multi_lots_are_one_issuer(self):
        wins = {}
        for issue, seq in zip(self.issues, zip(*self.paths)):
            ix = np.flatnonzero(seq)
            wins[issue["code"]] = ix, np.array(seq)[ix]
        count, lots, high, pnl, best = study.account(self.issues, wins, len(self.paths))
        for j, seq in enumerate(self.paths):
            self.assertEqual(count[j], sum(k > 0 for k in seq))
            self.assertEqual(lots[j], sum(seq))
            self.assertEqual(high[j], max(k * r["face"] for k, r in zip(seq, self.issues)))
            terms = [k * r["g"]["open"] for k, r in zip(seq, self.issues)]
            self.assertEqual(best["open"][j], max(0, *terms))
            self.assertEqual(pnl["free"][j], sum(terms))
            self.assertEqual(pnl["open"][j], sum(terms) - 4 * study.SCALE)

    def test_min_fee(self):
        self.assertAlmostEqual(study.gain(500, 550, 8) / study.SCALE, 45 - 500 * .02 * 8 / 365)


class SnapshotChecks(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.data = json.loads((study.ROOT / "results.json").read_text())
        cls.rows = study.load()

    def test_consistency(self):
        for name, digest in self.data["metadata"]["sourceSha256"].items():
            self.assertEqual(sha256((study.INPUTS / name).read_bytes()).hexdigest(), digest)
        for board in ["K", "C"]:
            for z in self.data[board].values():
                self.assertAlmostEqual(sum(z["lotProbs"]), 1)
                for entry in z["modes"].values():
                    groups = entry["groups"]
                    self.assertAlmostEqual(sum(g["prob"] for g in groups), 1)
                    self.assertAlmostEqual(entry["expected"], sum(g["contribution"] for g in groups))
                    self.assertLess(abs(entry["published"] - entry["expected"]), .02)
                    self.assertGreaterEqual(entry["dependence"], entry["dependenceMulti"])
                    self.assertAlmostEqual(groups[0]["prob"], z["lotProbs"][0])
                for bill in z["bills"]:
                    self.assertLessEqual(bill["below"], bill["negative"])
                    self.assertLessEqual(bill["negative"], bill["prob"])

    def test_exact_two_issuer_losses(self):
        # Independent two-issuer enumeration on the main period checks the sampled conditional rate.
        subset = [r for r in self.rows if r["board"] == "K" and r["sub"] >= "2022"]
        p0 = math.prod(r["masses"][0] / sum(r["masses"]) for r in subset)
        total = losses = 0
        for a, b in itertools.combinations(subset, 2):
            for k, wa in enumerate(a["masses"][1:], 1):
                for j, wb in enumerate(b["masses"][1:], 1):
                    probability = p0 * wa * wb / a["masses"][0] / b["masses"][0]
                    total += probability
                    if k * a["profit"] + j * b["profit"] < len(subset):
                        losses += probability
        group = self.data["K"]["since"]["modes"]["open"]["groups"][2]
        self.assertAlmostEqual(group["prob"], total)
        study.within(group["loss"], losses / total, group["simulated"])

    def test_snapshot_charges_and_dates(self):
        for r in self.rows:
            for mode in study.MODES:
                price = r["low"] if mode == "low" else r["op"]
                sale = price * 500
                net = sale - 500 * r["price"] - max(5, sale * .0025)
                net -= 500 * r["price"] * r["days"] * .02 / 365
                self.assertAlmostEqual(net, r["g"][mode] / study.SCALE)
                self.assertAlmostEqual(net * r["expected"] - (mode != "free"), r["net"][mode])


if __name__ == "__main__":
    unittest.main()
