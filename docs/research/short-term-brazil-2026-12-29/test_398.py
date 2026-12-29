import csv
import gzip
import json
import unittest
from pathlib import Path

import numpy as np
import pandas as pd
import study398 as s
from audit398 import flags
from source398 import parse

ROOT = Path(__file__).resolve().parent


class Brazil(unittest.TestCase):
    def test_input_format(self):
        b = bytearray(b" " * 245)
        for start, value in [
            (0, "012020052802TEST3"),
            (24, "010"),
            (39, "ON"),
            (52, "R$"),
            (56, "0000000001234"),
            (69, "0000000001256"),
            (82, "0000000001230"),
            (108, "0000000001241"),
            (152, "000000000000056700"),
            (170, "000000000070200000"),
            (210, "0000001"),
            (230, "BRTESTACNOR0"),
        ]:
            b[start : start + len(value)] = value.encode()
        self.assertEqual(
            parse(bytes(b)),
            [
                "20200528",
                "TEST3.BRTESTACNOR0",
                "ON",
                1234,
                1256,
                1230,
                1241,
                56700,
                70200000,
            ],
        )
        b[25:27] = b"20"
        self.assertIsNone(parse(bytes(b)))

    def test_signal_boundary(self):
        # Flat bars contribute no direction. Exactly three up, three down, ratio 1.3.
        hist = [("ON", 10, 12, 8, 10, 100, 1)] + [("ON", 10, 12, 8, 10, 90, 1)] * 4
        hist += [("ON", 10, 12, 8, 11, 130, 1), ("ON", 10, 12, 8, 9, 100, 1)] * 3
        self.assertEqual(flags(hist), ((False, False), (True, True)))
        hist[-2] = ("ON", 10, 12, 8, 11, 129, 1)
        self.assertEqual(flags(hist)[1], (True, False))

    def test_volume_never_uses_future(self):
        rng = np.random.default_rng(398)
        c = rng.integers(9, 12, size=(150, 3))
        v = rng.integers(1, 10, size=c.shape)
        patterns = s.mask_patterns(
            pd.DataFrame(np.full(c.shape, 10)), pd.DataFrame(c), pd.DataFrame(v)
        )
        for i in range(10, len(c)):
            for j in range(3):
                h = [
                    ("PN", 10, 12, 8, c[k, j].item(), v[k, j].item(), 1)
                    for k in range(i - 10, i + 1)
                ]
                self.assertEqual(
                    tuple((bool(a[i, j]), bool(b[i, j])) for a, b in patterns), flags(h)
                )

    def test_grouping(self):
        g = s.assign(np.arange(12), np.ones(12), np.array([True] * 6 + [False] * 6))
        self.assertEqual(g.tolist(), [3] * 4 + [4] * 2 + [1] * 2 + [2] * 4)
        hits = np.array([i in (2, 6, 8, 9) for i in range(12)])
        matches = s.matched(g, np.ones(12, dtype=bool), hits)
        self.assertEqual(len(matches), 1)
        self.assertEqual(matches[0][0].tolist(), [2])
        self.assertEqual(matches[0][1].tolist(), [0, 1, 3])

    def test_stress_benchmarks(self):
        a = np.array([[0.10, 0.09, 0.08, 0, 1, 0, 0.03, 0.02]])
        b = np.array([[0.05, 0.04, 0.03, 0, 1, 0, 0.01, 0.00]])
        row = s.record("20200528", a, b)
        self.assertAlmostEqual(row["diff"], 0.04)
        self.assertAlmostEqual(row["edge"], 0)
        self.assertAlmostEqual(row["delay"], 0.01)

    def test_rollup(self):
        with gzip.open(ROOT / "daily.csv.gz", "rt") as f:
            rows = list(csv.DictReader(f))
        results = json.loads((ROOT / "results.json").read_text())
        for k, obj in results["rules"].items():
            q = [r for r in rows if r["part"] == "main" and r["rule"] == k]
            self.assertEqual(len(q), len({r["day"] for r in q}))
            self.assertEqual(len(q), obj["main"]["days"])
            self.assertEqual(sum(int(r["n"]) for r in q), obj["main"]["signals"])
            wealth = high = 1
            worst = 0
            for row in q:
                wealth *= 1 + float(row["net"])
                high = max(high, wealth)
                worst = min(worst, wealth / high - 1)
            self.assertAlmostEqual(wealth - 1, obj["cumulative"])
            self.assertAlmostEqual(worst, obj["drawdown"])


if __name__ == "__main__":
    unittest.main()
