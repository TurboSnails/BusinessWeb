"""Synthetic tests run offline. Set L395_VERIFY=1 to replay the original French data."""
import csv
import json
import math
import os
import unittest
from pathlib import Path

import inputs
import run


class Rules(unittest.TestCase):
    def test_named_dates_and_boundaries(self):
        i = run.MONTHS.index("1992-07")
        idx = {"1991-04": [100]*7, "1992-04": list(range(90, 97))}
        local = {m: [0.0]*7 for m in run.MONTHS}
        local["1991-05"][6] = 0.05
        local["1992-04"][5] = 0.10
        for month in ("1991-04", "1992-05", "1992-06", "1992-07"):
            local[month][4] = 0.60
        d = run.decision(i, idx, local, False)
        self.assertEqual(d["E1"], (0.2,)*5+(0, 0))
        self.assertEqual(d["E2"], (0.2, 0.2, 0.2, 0, 0, 0.2, 0.2))
        idx["1992-04"].reverse()
        other = run.decision(i, idx, local, False)
        self.assertEqual(other["E2"], d["E2"])
        self.assertNotEqual(other["E1"], d["E1"])

    def test_full_e1_has_no_price_history_requirement(self):
        i = run.MONTHS.index("1991-01")
        idx = {"1989-10": [100]*7, "1990-10": [105]*7}
        d = run.decision(i, idx, {}, True)
        self.assertEqual(d["E1"], (0.2,)*5+(0, 0))
        self.assertNotIn("E2", d)

    def test_market_column_only(self):
        lines = []
        for currency, value in (("Dollar", "1.2"), ("Local", "-2.5"), ("Unrelated", "5")):
            lines.append(f"{currency} Returns Not Reqd")
            lines.extend(m.replace("-", "") + " " + value + " -99.99" for m in inputs.HOLD)
        usd, local = inputs.market_only(lines)
        self.assertEqual(usd["1991-01"], 0.012)
        self.assertEqual(local["2025-12"], -0.025)
        lines[1] = "199101 -99.99 2"
        with self.assertRaises(ValueError):
            inputs.market_only(lines)

    def test_half_year_drift_and_costs(self):
        u = {m: [0.0]*7 for m in inputs.HOLD}
        u["1992-07"][0] = 1.0
        u["1992-08"][0] = -0.5
        rf = dict.fromkeys(inputs.HOLD, 0.0)
        idx = dict.fromkeys(inputs.REER, [100]*7)
        rows, decisions = run.simulate(u, u, rf, idx, 0.001)
        self.assertEqual(len(decisions), 67)
        self.assertAlmostEqual(rows[0]["E1"], 1.2*0.999 - 1)
        self.assertAlmostEqual(rows[1]["E1"], -1/6)
        self.assertAlmostEqual(rows[6]["E1_traded"], 0)
        self.assertEqual(decisions[-1]["signal"], "2025-04")
        self.assertEqual(decisions[-1]["trade"], "2025-06")

    def test_saved_weights(self):
        with (run.HERE / "weights.csv").open() as f:
            rows = list(csv.DictReader(f))
        self.assertEqual(len(rows), 490)
        self.assertEqual(set(rows[0]), {"start", "signal", "trade", "market", "E1", "E2"})
        for i in range(0, 490, 7):
            group = rows[i:i+7]
            self.assertEqual([r["market"] for r in group], list(inputs.COUNTRIES))
            self.assertAlmostEqual(sum(float(r["E1"]) for r in group), 1)
            self.assertAlmostEqual(sum(float(r["E2"] or 0) for r in group), int(i >= 21))


@unittest.skipUnless(os.getenv("L395_VERIFY"), "set L395_VERIFY=1 for the source replay")
class SourceReplay(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        local = os.getenv("L395_KF")
        cls.panel = inputs.read_panel(Path(local) if local else None)

    def test_whole_half_buy_and_hold(self):
        for flag in (True, False):
            rows, decisions = run.simulate(*self.panel[:4], 0.001, flag)
            self.assertEqual(len(rows), 420 if flag else 402)
            for key in decisions[0]["weights"]:
                prior = [0]*7
                for block, d in enumerate(decisions):
                    target = d["weights"][key]
                    i = inputs.MONTHS.index(d["start"])
                    end = [w * math.prod(1+self.panel[0][m][j] for m in inputs.MONTHS[i:i+6])
                           for j, w in enumerate(target)]
                    fee = sum(abs(a-b) for a, b in zip(prior, target))*0.001
                    net = math.prod(1+r[key] for r in rows[block*6:block*6+6])
                    self.assertAlmostEqual(net, (1-fee)*sum(end), places=12)
                    prior = [v/sum(end) for v in end]

    def test_replay_summary_and_weights(self):
        report, decisions = run.study(self.panel)
        saved = json.loads((run.HERE / "summary.json").read_text())
        self.assertEqual(report["sha256"], saved["sha256"])
        for mode in ("main", "stress"):
            for p, stats in report[mode].items():
                for k, metrics in stats.items():
                    for name, value in metrics.items():
                        self.assertAlmostEqual(value, saved[mode][p][k][name], places=10)
        with (run.HERE / "weights.csv").open() as f:
            rows = list(csv.DictReader(f))
        for i, d in enumerate(decisions):
            for j, r in enumerate(rows[i*7:i*7+7]):
                self.assertEqual(r["start"], d["start"])
                for k in ("E1", "E2"):
                    if k in d["weights"]:
                        self.assertAlmostEqual(float(r[k]), d["weights"][k][j])


if __name__ == "__main__":
    unittest.main()
