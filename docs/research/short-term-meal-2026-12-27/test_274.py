import unittest
from itertools import combinations
from statistics import mean

import meal274 as m
import numpy as np
from check274 import bounds, keys, possibilities


class Replay(unittest.TestCase):
    def test_us_sessions(self):
        us = ["2024-02-08", "2024-02-09", "2024-02-12", "2024-02-19"]
        self.assertEqual(m.choice(us, "2024-02-08", "2024-02-19"), us[:3])
        self.assertEqual(m.choice(us, "2024-02-09", "2024-02-12"), [us[1]])
        self.assertFalse(m.choice(us, "2024-02-13", "2024-02-19"))

    def test_reports(self):
        dates = m.calendar()
        self.assertEqual(len(dates), 82)
        self.assertIn("2025-11-14", dates)
        self.assertFalse({"2025-10-09", "2025-11-10"} & dates)

    def test_directions(self):
        self.assertEqual(m.group(True, 1, 0), "W+")
        self.assertEqual(m.group(False, -1, 1), "-+")
        self.assertEqual(m.group(False, -1, 0), "")
        self.assertEqual(m.group(True, 0, 1), "")
        self.assertTrue(
            m.compare({"status": "use", "report": False, "sm": 1, "key": ""}, "W+")
        )
        self.assertFalse(
            m.compare({"status": "use", "report": True, "sm": 1, "key": "W+"}, "++")
        )

    def test_state(self):
        self.assertEqual(m.state(1000, 1095, 1040, 900), "miss")
        self.assertEqual(m.state(1000, 1000, 905, 900), "risk")
        self.assertEqual(m.state(1000, 1000, 1000, 0), "miss")

    def test_fees(self):
        self.assertAlmostEqual(m.ret(9995, 10005, 5), 0)
        self.assertAlmostEqual(m.ret(999, 1001, tick=1), 0)
        self.assertAlmostEqual(m.ret(1000, 1000, 5), -10 / 1.0005)

    def test_cash(self):
        row = {
            "d": "d",
            "fill": "ok",
            "prev": 1500,
            "o": 1500,
            "c": 1501,
            "v": 10000000,
        }
        ledger = m.account([row, {**row, "fill": "miss"}])
        q = ledger["log"][0][1]
        self.assertTrue(
            q % 100 == 0 and q * 1.65 * 1.0005 <= 1e6 < (q + 100) * 1.65 * 1.0005
        )
        self.assertAlmostEqual(
            ledger["cash"], 1e6 + q * (1.501 * 0.9995 - 1.5 * 1.0005)
        )
        self.assertEqual(ledger["log"][1][1], 0)

    def test_range(self):
        bad = possibilities([1, 5, 2, 3])
        self.assertEqual(keys(True, bad, ["+"]), {"", "W+", "W-"})
        self.assertEqual(keys(False, ["-"], bad), {"", "--", "-+"})
        fixed = [7, 11]
        other = [1, 6, 7, 12, -10]
        vals = [
            mean(fixed + list(c))
            for j in range(len(other) + 1)
            for c in combinations(other, j)
        ]
        self.assertEqual(bounds(fixed, other), [min(vals), max(vals)])

    def test_blocks(self):
        for n in [21, 22, 23]:
            x = np.arange(n * 2).reshape(-1, 2)
            starts = np.random.default_rng(274).integers(n, size=(m.B, (n + 10) // 11))
            sample = ((starts[:10, :, None] + np.arange(11)) % n).reshape(10, -1)[:, :n]
            np.testing.assert_array_equal(m.resample(x)[:10], x[sample].sum(1))

    def test_holm(self):
        self.assertEqual(
            m.holm({"x": 0.01, "y": 0.011, "z": 0.7}), {"x": 0.03, "y": 0.03, "z": 0.7}
        )


if __name__ == "__main__":
    unittest.main()
