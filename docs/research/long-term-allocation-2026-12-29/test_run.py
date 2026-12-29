"""Offline unit and replay checks for L-405."""
import csv
import json
import math
import unittest

import run


class TestPricing(unittest.TestCase):
    def test_par_dirty_and_maturity(self):
        for rate in (0.0, 0.025, 0.142):
            for maturity in (6, 12, 48, 60):
                self.assertAlmostEqual(run.price(rate, rate, maturity), 1)
            self.assertAlmostEqual(run.price(rate, rate, 11), (1+rate/2)**(1/6))
            self.assertEqual(run.price(rate, 0.2, 0), 1)

    def test_interpolation(self):
        curve = (0.02, 0.03, 0.05)
        for left, expected in ((3, 0.02), (12, 0.02), (24, 0.025), (36, 0.03),
                               (48, 0.04), (60, 0.05)):
            self.assertAlmostEqual(run.interpolate(curve, left), expected)

    def test_signal_tie_and_roll(self):
        flat, _ = run.choose((0.055, 0.055, 0.055))
        self.assertEqual((flat["E1"], flat["E2"]), (1, 1))
        curved, roll = run.choose((0.051, 0.04, 0.05))
        self.assertGreater(roll, 0.001)
        self.assertEqual((curved["E1"], curved["E2"]), (1, 5))

    def test_fees(self):
        self.assertAlmostEqual(run.transaction(0, 0, 1), 0.0008)
        self.assertAlmostEqual(run.transaction(0.6, 0.4, 1), 0.0004)
        self.assertAlmostEqual(run.transaction(0.6, 0.0, 3), 0.0006)
        self.assertAlmostEqual(run.drawdown([-0.2, 0.5, -0.1]), 0.2)


class TestReplay(unittest.TestCase):
    def test_no_december_signal(self):
        curves, returns = run.inputs()
        _, original = run.simulate(curves, returns)
        for y in run.YEARS:
            curves[f"{y-1}-12"] = (0.1, 0.05, 0.03)
        _, changed = run.simulate(curves, returns)
        self.assertEqual(original, changed)

    def test_closed_form_annual_bond_and_stock_values(self):
        # No monthly path used to price year-end wealth. Four years remaining = 8 coupons.
        curves, returns = run.inputs()
        for multiplier in (1, 3):
            rows, signals = run.simulate(curves, returns, multiplier)
            self.assertEqual(len(rows), 756)
            old = {k: (0, 0) for k in run.KEYS}
            for i, y in enumerate(run.YEARS):
                path = rows[i*12:(i+1)*12]
                signal = signals[i]
                g = math.prod(1+returns[r["month"]][0] for r in path)*(1-0.0003/12)**12
                y1, _, y5 = curves[f"{y-1}-12"]
                _, end3, end5 = curves[f"{y}-12"]
                h = (end3+end5)/4
                p4 = 1 + (y5/2-h) * (1-(1+h)**(-8))/h
                for key, term in (("B", 5), ("S", 1), ("E1", signal["E1"]), ("E2", signal["E2"])):
                    stock, bond = old[key]
                    fee = multiplier * (abs(0.6-stock)*0.001 + 0.4*0.0005 + bond*0.0005)
                    end = 0.6*g + 0.4*(1+y1 if term == 1 else p4+y5)
                    actual = math.prod(1+r[key] for r in path)
                    self.assertAlmostEqual(actual, (1-fee)*end, places=12)
                    old[key] = (0.6*g/end, 0.4*p4/end if term == 5 else 0)

    def test_outputs(self):
        result, signals = run.study()
        saved = json.loads((run.HERE / "summary.json").read_text())
        self.assertEqual(result["disagree"], saved["disagree"])
        for mode in ("main", "stress"):
            for p, values in result[mode].items():
                for key, stats in values.items():
                    for name, value in stats.items():
                        self.assertAlmostEqual(value, saved[mode][p][key][name], places=10)
        for key in ("E1", "E2"):
            for a, b in zip(saved["diagnostics"][key]["interval"], result["diagnostics"][key]["interval"]):
                self.assertAlmostEqual(a, b, places=10)
        with (run.HERE / "signals.csv").open() as f:
            saved_decisions = list(csv.DictReader(f))
        self.assertEqual(saved_decisions, [{k: str(v) for k, v in d.items()} for d in signals])


if __name__ == "__main__":
    unittest.main()
