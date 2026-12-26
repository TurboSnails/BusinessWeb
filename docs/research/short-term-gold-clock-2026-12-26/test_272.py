import gzip
import json
import unittest
from pathlib import Path

import audit272 as a
import gold272 as g
import numpy as np
import source272 as src

ROOT = Path(__file__).resolve().parent


class Gold(unittest.TestCase):
    def test_local_date(self):
        self.assertEqual(src.local(1460995200000), "2016-04-19")

    def test_cents(self):
        self.assertEqual(src.cents(788.4), 78840)
        self.assertEqual(src.cents("7.012", 1000), 7012)

    def test_strict_cut(self):
        self.assertEqual(
            [g.side(x, 50000) for x in (49950, 49951, 50049, 50050, None)],
            ["D", "N", "N", "U", None],
        )

    def test_fee(self):
        self.assertAlmostEqual(g.bp(5000, 5000, 3), -60000 / 10003)
        self.assertAlmostEqual(g.bp(5000, 5002, 3, 1), g.bp(5000, 5000, 3))

    def test_limits(self):
        self.assertEqual(g.status(10000, 10950, 10000, 1000), "miss")
        self.assertEqual(g.status(10000, 9900, 9050, 1000), "blocked")
        self.assertEqual(g.status(10000, 10000, 9051, 1000), "ok")

    def test_calendar(self):
        rows, audit = g.inputs()
        self.assertEqual(audit["extra"], ["2024-02-09"])
        self.assertFalse(audit["oldDiff"])
        missing = [
            r["trade"] for r in rows["518800"] if r["label"] is None and r["spot"]
        ]
        self.assertEqual(missing, ["2026-04-14", "2026-04-15"])
        self.assertEqual(sum(r["label"] is None for r in rows["518880"]), 2)

    def test_blocks(self):
        for n in [22, 27, 1744]:
            starts = np.random.default_rng(272).integers(
                n, size=(21, (n + 10) // 11), dtype=np.int32
            )
            for j, d in enumerate(starts):
                idx = ((d[:, None] + np.arange(11)) % n).flatten()[:n]
                np.testing.assert_array_equal(
                    g.counts(n)[j], np.bincount(idx, minlength=n)
                )

    def test_hac(self):
        u = np.arange(41) - 20
        self.assertAlmostEqual(
            g.lrv(u), np.sum(np.convolve(u, np.ones(11)) ** 2) / 11, places=7
        )

    def test_booking(self):
        case = {
            "trade": "2026-01-05",
            "label": "U",
            "ref": 10000,
            "open": 10000,
            "low": 9900,
            "close": 10000,
            "lots": 1234567,
            "status": "ok",
        }
        r = g.book([case], "U")
        self.assertEqual(case["units"], 90800)
        self.assertAlmostEqual(r["ending"], 1000000 - 90800 * 10 * 0.0006)

    def test_no_overlap(self):
        z = a.verify()
        self.assertEqual(z["518880U"]["books"]["delay"]["trades"], 415)
        self.assertEqual(z["518800U"]["blocked"][0]["floor"], 9802)
        self.assertEqual(len(z["518800D"]["blocked"]), 0)

    def test_round_trip(self):
        rs = json.loads(gzip.decompress((ROOT / "panel.json.gz").read_bytes()))
        s = json.loads((ROOT / "results.json").read_text())
        for code, rows in rs.items():
            for k in ["U", "D"]:
                o = s["rules"][code + k]
                self.assertEqual(o["holm"], 1)
                self.assertFalse(o["watch"])
                self.assertEqual(o["n"], sum(v["label"] == k for v in rows))


if __name__ == "__main__":
    unittest.main()
