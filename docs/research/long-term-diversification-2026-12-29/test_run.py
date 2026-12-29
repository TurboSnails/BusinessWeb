"""Synthetic tests, independent sector scoring and annual accounting checks."""
import csv
import json
import math
import unittest
from itertools import combinations

import run


class Rules(unittest.TestCase):
    def test_ties(self):
        panel = [(i,) * 7 for i in range(62)]
        selected = run.select(panel, 61)
        self.assertEqual(selected["E1"], tuple(range(5)))
        self.assertEqual(selected["E2"], tuple(range(5)))
        self.assertEqual(len(selected["B"]), 7)
        with self.assertRaises(ValueError):
            run.select(panel, 60)

    def test_bad_months(self):
        sample = [(0, 1, 1), (0, 0, 0), (1, 0, 1), (2, 2, 0)]
        pairs = run.pair_scores(sample, 2)
        self.assertEqual(pairs[0, 1][1], 1)
        self.assertEqual(pairs[1, 2][1], 1)
        self.assertEqual(pairs[0, 2][1], 1)

    def test_signal_window(self):
        names, months, panel, _, _ = run.inputs("kf")
        i = months.index("1980-01")
        original = run.select(panel, i)
        for j in (i-62, i-1, i, i+1):
            panel[j] = tuple((-1)**k * 100 for k in range(len(names)))
        self.assertEqual(original, run.select(panel, i))

    def test_initial_peak(self):
        rows = [dict(E1=r, rf=0, E1_traded=0) for r in (-0.2, 0.5, -0.1)]
        self.assertAlmostEqual(run.metrics(rows, "E1")["mdd"], 0.2)


class Frozen(unittest.TestCase):
    def test_independent_selection(self):
        # Compare scoring based on standardized returns and per-month collision counts.
        for source in ("kf", "etf"):
            names, months, panel, _, _ = run.inputs(source)
            start, end = run.PERIODS[source][0]
            for year in (start, 2010, end):
                i = months.index(f"{year}-01")
                data = list(zip(*panel[i-61:i-1]))
                vectors, tails = [], []
                for col in data:
                    centered = [r-sum(col)/60 for r in col]
                    norm = math.sqrt(sum(r*r for r in centered))
                    vectors.append([x/norm for x in centered])
                    tails.append(set(sorted(range(60), key=col.__getitem__)[:12]))
                ranks = []
                for picks in combinations(range(len(names)), 5):
                    norm2 = sum(sum(vectors[k][m] for k in picks)**2 for m in range(60))
                    corr = (norm2 - 5) / 20
                    shared = sum(math.comb(sum(m in tails[k] for k in picks), 2) for m in range(60))
                    ranks.append((shared, round(corr, 12), picks))
                selected = run.select(panel, i)
                self.assertEqual(min(ranks)[2], selected["E2"])
                self.assertEqual(min(r[1:] for r in ranks)[1], selected["E1"])

    def test_yearly_accounting(self):
        for source in ("kf", "etf"):
            data = run.inputs(source)
            names, months, panel, _, _ = data
            start, end = run.PERIODS[source][0]
            alloc = {y: run.select(panel, months.index(f"{y}-01")) for y in range(start, end+1)}
            trades = 0.001 if source == "kf" else 0.0005
            fund = 0.001 if source == "kf" else 0
            for multiplier in (1, 3):
                rows = run.simulate(data, alloc, source, multiplier)
                for key in ("B", "E1", "E2"):
                    old = [0]*len(names)
                    for n, (year, selected) in enumerate(alloc.items()):
                        i = months.index(f"{year}-01")
                        picks = selected[key]
                        w = [int(j in picks)/len(picks) for j in range(len(names))]
                        fee = trades*multiplier*sum(abs(a-b) for a, b in zip(w, old))
                        values = [weight * math.prod(1+r[j] for r in panel[i:i+12])
                                  for j, weight in enumerate(w)]
                        net = math.prod(1+r[key] for r in rows[12*n:12*n+12])
                        self.assertAlmostEqual(net, sum(values)*(1-fee)*(1-fund/12)**12, places=11)
                        old = [x/sum(values) for x in values]

    def test_saved_results(self):
        saved = json.loads((run.HERE / "summary.json").read_text())
        self.assertEqual(saved["sha256"], run.HASH)
        with (run.HERE / "selections.csv").open() as f:
            picks = list(csv.DictReader(f))
        for source in ("kf", "etf"):
            calculated, expected = run.study(source)
            report = saved if source == "kf" else saved["etf"]
            self.assertEqual([r for r in picks if r["sample"] == source],
                             [{k: str(v) for k, v in row.items()} for row in expected])
            for mode in ("main", "stress"):
                for p, strategies in calculated[mode].items():
                    for k, values in strategies.items():
                        for metric, value in values.items():
                            self.assertAlmostEqual(report[mode][p][k][metric], value, places=10)
            for key in ("B", "E1", "E2"):
                for metric in ("corr", "co_tail"):
                    self.assertAlmostEqual(report["mechanism"][key][metric],
                                           calculated["mechanism"][key][metric], places=10)


if __name__ == "__main__":
    unittest.main()
