import gzip
import json
import unittest
from statistics import mean

from audit311 import calculate, replay
from study311 import CN, HERE, TAPE, annual, calendar, days, stats, trade


class Tet(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.z = json.loads(gzip.decompress(TAPE.read_bytes()))
        cls.result = json.loads((HERE / "results.json").read_text())
        cls.cal = calendar(cls.z)

    def test_calendar(self):
        self.assertEqual(len(self.cal), 935)
        self.assertNotIn("2018-01-23", self.cal)
        self.assertNotIn("2018-01-24", self.cal)
        self.assertIn("2018-01-25", self.cal)
        for r in self.result["index"]["rows"]:
            self.assertLess(r["days"][3], r["anchor"])
            self.assertGreater(r["days"][4], r["anchor"])
            self.assertEqual(days(r["days"][3], r["days"][4]), r["span"])

    def test_four_trades(self):
        self.assertAlmostEqual(replay(100, 20, 110, 24, 0, 0), 0.1)
        self.assertAlmostEqual(
            replay(100, 20, 110, 24, 0.01, 0.02), 1.2 * (0.98 / 1.01) ** 2 - 1.1
        )
        self.assertLess(replay(100, 20, 100, 20, 0.01, 0.02), 0)

    def test_limits(self):
        ds = list(range(7))
        q = {i: [1, 1, 1, 1, 10] for i in ds}
        q[3][3] = 1.1
        self.assertIsNone(trade([q, q], ds, 0, True))
        self.assertIsNotNone(trade([q, q], ds, 0, False))
        q[3][-1] = 0
        self.assertIsNone(trade([q, q], ds, 0, False))
        self.assertIsNone(trade([q, q], ds, -1, False))

    def test_replay(self):
        self.assertEqual(calculate(), json.loads((HERE / "audit.json").read_text()))
        for key, pack in self.result.items():
            s = pack["stats"]
            self.assertFalse(s["watch"])
            self.assertEqual(s["n"], 11 if key == "index" else 4)
            self.assertAlmostEqual(s["net"], mean(r["net"] for r in pack["rows"]))
            for r in pack["rows"]:
                self.assertGreater(r["net"], r["double"])
                self.assertGreater(r["gross"], r["net"])
                self.assertTrue(all(abs(int(q)) > 6 for q in r["controls"]))
                self.assertEqual(len(r["days"]), 7)
                self.assertAlmostEqual(
                    r["segments"][0], r["mid"]["segments"][0] - r["base"]["segments"][0]
                )

    def test_controls(self):
        cn = {r["cny"][:4]: r for r in json.loads(CN.read_text())["510500"]["rows"]}
        for key, pack in self.result.items():
            for row in pack["rows"]:
                self.assertEqual(row, annual(key, row["anchor"], self.cal, self.z, cn))
            sim = stats(pack["rows"], "2021" if key == "index" else "2025")
            self.assertEqual(sim["ci"], pack["stats"]["ci"])
            self.assertAlmostEqual(pack["stats"]["holm"], 1)

    def test_premium(self):
        f = calculate()["fund"]
        self.assertIsNone(f[1]["navReturn"])
        self.assertIsNone(f[1]["premium0"])
        self.assertAlmostEqual(f[-1]["premium0"], 14690 / 13263.18 - 1)
        self.assertAlmostEqual(f[-1]["navReturn"], 14141.38 / 13263.18 - 1)
        self.assertGreater(f[-1]["capacity"], 0.29)
        for r in f:
            if r["nav0"] is not None:
                self.assertAlmostEqual(
                    r["midIndex"] + r["tracking"] + r["pricing"], r["midPrice"]
                )


if __name__ == "__main__":
    unittest.main()
