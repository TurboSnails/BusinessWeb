"""L-388 synthetic and frozen-panel checks. Run here with python3 -B -m unittest."""
import csv
import json
import math
import unittest
from statistics import fmean

import run


class TestRules(unittest.TestCase):
    def test_lag_and_selection(self):
        # Loadings rise by country number. Last December and January must not matter.
        panel = [tuple((j + 1) * (i + 1) / 100000 for j in range(14)) for i in range(36)]
        expected = (0.2,) * 5 + (0.0,) * 9
        for shock in (-0.95, 8.0):
            future = [(shock,) + (0.0,) * 13] * 2
            targets, rev, slopes = run.decision(panel + future, [0.0] * 36 + [shock] * 2, 37)
            self.assertEqual(targets["E1"], expected)
            self.assertEqual(targets["E2"], expected)
            self.assertAlmostEqual(slopes[0], 1 / 7.5)
            self.assertAlmostEqual(rev[0], run.compound(row[0] for row in panel))
        self.assertEqual(run.bottom_five([0] * 14), expected)

    def test_excess_beta_and_intercept(self):
        self.assertAlmostEqual(run.beta([0.3, 0.5, 0.7], [-0.1, 0, 0.1]), 2)

    def test_drift_and_costs(self):
        ret, weights, volume = run.step((0, 0), (0.5, 0.5), (1, 0), 0.001)
        self.assertEqual(volume, 1)
        self.assertAlmostEqual(ret + 1, 1.5 * 0.999)
        self.assertAlmostEqual(weights[0], 2/3)
        ret, _, volume = run.step(weights, None, (-0.3, 0), 0.001)
        self.assertEqual(volume, 0)
        self.assertAlmostEqual(ret, -0.2)
        ret, _, volume = run.step(weights, (0.5, 0.5), (0, 0), 0.001)
        self.assertAlmostEqual(volume, 1/3)
        self.assertAlmostEqual(ret, -0.001/3)
        self.assertEqual(run.step((1, 0), (0, 1), (0, 0), 0.001)[2], 2)

    def test_peak_includes_start(self):
        self.assertAlmostEqual(run.drawdown([-0.2, 0.5, -0.1]), 0.2)
        self.assertAlmostEqual(run.drawdown([0.2, -0.1, -0.1]), 0.19)


class TestFrozenFiles(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.panel, cls.rf, cls.hashes = run.read_panel()
        cls.rows, cls.signals = run.simulate(cls.panel, cls.rf, 0.001)

    def test_annual_holdings_against_buy_and_hold(self):
        # Independently compound each selected country, then sum the cash amounts.
        previous = {key: run.ZERO for key in ("B", "U", "E1", "E2")}
        for offset, annual in enumerate(run.annual(self.rows)):
            records = self.signals[offset*14:(offset+1)*14]
            i = run.MONTHS.index(str(annual["year"]) + "-01")
            factors = [math.prod(1 + x for x in col) for col in zip(*self.panel[i:i+12])]
            for k in previous:
                target = ([1/14] * 14 if k == "B" else [0]*13 + [1] if k == "U"
                          else [r[k] for r in records])
                self.assertAlmostEqual(sum(target), 1)
                if k.startswith("E"):
                    self.assertEqual(target.count(0.2), 5)
                cost = sum(abs(a-b) for a, b in zip(previous[k], target)) / 1000
                end = [w*g for w, g in zip(target, factors)]
                self.assertAlmostEqual((1-cost)*sum(end), 1 + annual[k], places=12)
                previous[k] = [x/sum(end) for x in end]

    def test_saved_outputs(self):
        self.assertEqual(len(self.rows), 540)
        self.assertEqual(len(self.signals), 630)
        d = json.loads((run.HERE / "summary.json").read_text())
        self.assertEqual(d["sha256"], self.hashes)
        for name, rows in (("main", self.rows), ("stress", run.simulate(self.panel, self.rf, 0.003)[0])):
            for period, stats in run.summary(rows).items():
                for key, measures in stats.items():
                    for measure, value in measures.items():
                        self.assertAlmostEqual(value, d[name][period][key][measure], places=10)
        for filename, data in (("annual.csv", run.annual(self.rows)), ("monthly.csv", self.rows),
                               ("signals.csv", self.signals)):
            with (run.HERE / filename).open() as f:
                saved = list(csv.DictReader(f))
            self.assertEqual(len(saved), len(data))
            self.assertFalse({"rf", "U", "U_nav", "return36", "beta36"} & saved[0].keys())
            for row, record in zip(saved, run.public_rows(data)):
                self.assertEqual(row.keys(), record.keys())
                for k, v in record.items():
                    if isinstance(v, str):
                        self.assertEqual(row[k], v)
                    else:
                        self.assertAlmostEqual(float(row[k]), v, places=10)

    def test_signal_excess_covariance(self):
        for start in range(0, len(self.signals), 14):
            records = self.signals[start:start+14]
            i = run.MONTHS.index(str(records[0]["year"]) + "-01")
            window = range(i-37, i-1)
            market = [fmean(self.panel[m]) - self.rf[m] for m in window]
            for j, record in enumerate(records):
                y = [self.panel[m][j] - self.rf[m] for m in window]
                b = ((fmean(x*z for x, z in zip(market, y)) - fmean(market)*fmean(y))
                     / (fmean(x*x for x in market) - fmean(market)**2))
                self.assertAlmostEqual(b, record["beta36"], places=11)
                self.assertAlmostEqual(record["return36"], run.compound(self.panel[m][j] for m in window))


if __name__ == "__main__":
    unittest.main()
