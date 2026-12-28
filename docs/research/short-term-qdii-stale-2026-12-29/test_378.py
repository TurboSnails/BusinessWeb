import json
import math
import unittest

from study378 import HERE, base, classify, contrast, lib, passed, phases, signal
from timing378 import rotated


class Tests(unittest.TestCase):
    def test_threshold(self):
        self.assertEqual(signal("513520", "2022-08-08", "1.030", 1), (3.0, True))
        self.assertFalse(signal("513520", "2022-08-08", "1.029", 1)[1])

    def test_fold(self):
        self.assertFalse(signal("159941", "2022-07-04", "2.384", 0.5992)[1])
        self.assertTrue(signal("159941", "2022-07-01", "2.384", 0.5992)[1])
        self.assertFalse(signal("159941", "2022-07-05", "0.604", 0.6086)[1])
        self.assertEqual(lib.split("159941", "2022-07-04", "2022-07-05"), 4)

    def test_missing(self):
        for p, n in [(None, 0.83), ("1.01", None)]:
            self.assertEqual(signal("513520", "2022-08-08", p, n), (None, None))

    def test_null_excluded(self):
        r = contrast(
            [{"high": h, "gain": g} for h, g in [(None, -90), (True, 2), (False, 1)]]
        )
        self.assertEqual(r["diff"], 1)

    def test_classification(self):
        self.assertEqual(
            [
                classify({"high": h, "warning": w})
                for h in (True, False, None)
                for w in (True, False)
            ],
            ["both", "old", "notice", "none", "missing", "missing"],
        )

    def test_skip_sign(self):
        self.assertAlmostEqual(base.gain(1000, 1000), 100 * 2 / 1001)
        self.assertLess(base.gain(1000, 1100), 0)

    def test_offsets(self):
        rows = [
            {
                "date": str(i).zfill(2),
                "status": "sold",
                "exit": str(i + 6).zfill(2),
                "gain": 10,
                "high": i < 6,
                "warning": False,
            }
            for i in range(12)
        ]
        rows[0]["exit"] = "07"
        rows[1]["status"] = "cash"
        rows[2]["status"] = "marked"
        rows[3]["high"] = None
        a = phases(rows)
        self.assertEqual([r["n"] for r in a], [1, 1, 1, 2, 2, 2])
        self.assertEqual(a[0]["rule"], 0)
        self.assertTrue(a[2]["marked"])
        self.assertAlmostEqual(a[3]["rule"], -19)
        self.assertAlmostEqual(a[4]["delta"], 9)

    def test_circular(self):
        rows = [{"high": (i == 1), "gain": g} for i, g in enumerate([5, 10, -10])]
        self.assertEqual(len(rotated(rows)), 3)
        self.assertAlmostEqual(
            math.fsum(rotated(rows)), 0.95 * 1.1 + 0.95 * 0.9 + 0.9 * 1.1
        )

    def test_gate(self):
        s = json.loads((HERE / "results.json").read_text())["513520"]
        self.assertTrue(passed(s))
        for k, v in [
            ("holm", 0.051),
            ("t", 2.49),
            ("unresolved", 1),
            ("free", 0.0),
            ("trim", None),
            ("marked", 1),
        ]:
            self.assertFalse(passed(s | {k: v}))

    def test_account(self):
        rows = [
            {"date": "1", "exit": "4", "status": "sold", "gain": 3},
            {"date": "2", "exit": "5", "status": "sold", "gain": 7},
            {"date": "4", "exit": "6", "status": "sold", "gain": 5},
        ]
        a = base.account(rows)
        self.assertEqual(a["dates"], ["1", "4"])
        self.assertAlmostEqual(a["returnPct"], 100 * (0.97 * 0.95 - 1))


if __name__ == "__main__":
    unittest.main()
