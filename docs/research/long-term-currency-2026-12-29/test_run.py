"""L-392 synthetic timing, selection, accounting and output checks."""
import csv
import json
import math
import unittest

import run


class TimingAndMechanism(unittest.TestCase):
    def test_first_window_and_excluded_months(self):
        i = run.MONTHS.index("1981-01")
        first = run.MONTHS.index("1979-11")
        last = run.MONTHS.index("1980-10")
        index = {"1979-10": [100]*14, "1980-10": list(range(90, 104))}
        local = [[0.0]*14 for _ in run.MONTHS]
        for m in (first, last):
            local[m] = [0.01*j for j in range(14)]
        for m in (first-1, last+1, i-1, i):
            local[m][0] = 9.0
        targets, change, strength = run.decision(i, local, index)
        self.assertAlmostEqual(change[0], -0.1)
        self.assertAlmostEqual(strength[5], 1.05**2 - 1)
        self.assertEqual(targets["E1"], (0.2,)*5 + (0,)*9)
        self.assertEqual(targets["E2"], (0,)*2 + (0.2,)*5 + (0,)*7)

    def test_ties(self):
        i = run.MONTHS.index("1981-07")
        index = {"1980-04": [100]*14, "1981-04": [100]*14}
        targets, _, _ = run.decision(i, [[0.0]*14 for _ in run.MONTHS], index)
        self.assertEqual(targets["E1"], (0.2,)*5 + (0,)*9)
        self.assertEqual(targets["E1"], targets["E2"])

    def test_fx_interaction(self):
        local = [[0.0]*14 for _ in run.MONTHS]
        usd = [[0.0]*14 for _ in run.MONTHS]
        i = run.MONTHS.index("1981-01")
        usd[i][0], local[i][0] = 0.32, 0.20
        signals = [dict(start="1981-01", E1=int(j == 0), E2=int(j == 1)) for j in range(14)]
        h = run.attribution(usd, local, signals)[0]
        self.assertAlmostEqual(h["E1_fx"], 0.12)
        self.assertAlmostEqual(h["E2_fx"], 0.0)


class FrozenPanel(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.usd, cls.local, cls.rf, cls.index, cls.hashes = run.inputs()
        cls.rows, cls.signals = run.simulate(cls.usd, cls.local, cls.rf, cls.index, 0.001)
        cls.halves = run.attribution(cls.usd, cls.local, cls.signals)

    def test_alignment(self):
        codes = dict(Australia="AU", Belgium="BE", Canada="CA", France="FR",
                     Germany="DE", Italy="IT", Japan="JP", Netherlands="NL",
                     Norway="NO", Spain="ES", Sweden="SE", Switzerland="CH",
                     UK="GB", US="US")
        self.assertEqual(dict(zip(run.COUNTRIES, run.CODES)), codes)
        self.assertEqual(len(self.rows), 540)
        self.assertEqual(len(self.signals), 1260)
        self.assertEqual(len(self.halves), 90)
        self.assertEqual(self.signals[-1]["signal"], "2025-04")
        self.assertEqual(self.signals[-1]["trade"], "2025-06")
        self.assertEqual(self.signals[-1]["start"], "2025-07")
        for group in range(90):
            rows = self.signals[group*14:group*14+14]
            weak = sorted(rows, key=lambda r: (r["reer12"], r["country"]))
            confirmed = sorted(weak[:7], key=lambda r: (-r["local12"], r["country"]))
            for k, ranking in (("E1", weak), ("E2", confirmed)):
                self.assertEqual({r["country"] for r in rows if r[k]},
                                 {r["country"] for r in ranking[:5]})

    def test_independent_half_year_accounting(self):
        for k in run.KEYS:
            prior = [0]*14
            for block, h in enumerate(self.halves):
                picks = self.signals[block*14:block*14+14]
                weights = {"B": [1/14]*14, "U": [0]*13+[1]}.get(k)
                if weights is None:
                    weights = [s[k] for s in picks]
                i = run.MONTHS.index(h["start"])
                gross = [w * math.prod(1 + r[j] for r in self.usd[i:i+6])
                         for j, w in enumerate(weights)]
                cost = sum(abs(a-b) for a, b in zip(prior, weights)) / 1000
                net = math.prod(1 + r[k] for r in self.rows[block*6:block*6+6])
                self.assertAlmostEqual(net, (1-cost) * sum(gross), places=12)
                self.assertAlmostEqual(sum(gross)-1, h[k+"_local"] + h[k+"_fx"], places=12)
                prior = [v/sum(gross) for v in gross]

    def test_outputs(self):
        result = json.loads((run.HERE / "summary.json").read_text())
        self.assertEqual(result["sha256"], self.hashes)
        stress, _ = run.simulate(self.usd, self.local, self.rf, self.index, 0.003)
        for name, data in (("main", self.rows), ("stress", stress)):
            for period, stats in run.summary(data).items():
                for k, measures in stats.items():
                    for metric, value in measures.items():
                        self.assertAlmostEqual(result[name][period][k][metric], value, places=10)
        for name, rows in (("monthly", self.rows), ("annual", run.core.annual(self.rows)),
                           ("signals", self.signals), ("attribution", self.halves)):
            with (run.HERE / (name+".csv")).open() as f:
                saved = list(csv.DictReader(f))
            self.assertEqual(len(saved), len(rows))
            self.assertFalse({"rf", "U", "U_nav", "U_usd", "U_local", "local12"} & saved[0].keys())
            for a, b in zip(saved, run.core.public_rows(rows)):
                self.assertEqual(a.keys(), b.keys())
                for k, v in b.items():
                    if isinstance(v, str):
                        self.assertEqual(a[k], v)
                    else:
                        self.assertAlmostEqual(float(a[k]), v, places=10)


if __name__ == "__main__":
    unittest.main()
