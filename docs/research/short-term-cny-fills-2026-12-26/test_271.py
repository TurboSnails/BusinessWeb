import gzip
import json
import unittest
from pathlib import Path

import check271
import fills271 as f

ROOT = Path(__file__).resolve().parent


def bar(t, p="1100.2", vol=6):
    return [f"2020-02-06 {t}:00", p, p, p, p, str(vol)]


class Checks(unittest.TestCase):
    def test_separate_open(self):
        raw = [bar("09:30", "1100", 4), bar("09:45"), bar("10:00", "1098")]
        q = f.decode(raw, 15, 11002)
        self.assertEqual(q["first"], [11000, 11002, 11000, 11002, 10])
        self.assertEqual(q["half"], [11000, 11002, 10980, 10980, 16])
        self.assertFalse(q["grid"])

    def test_close_label(self):
        raw = [bar("09:45"), bar("10:00"), bar("15:00"), bar("15:15", "1100", 2)]
        self.assertEqual(f.decode(raw, 15, 11000)["full"][3:], [11000, 20])
        self.assertEqual(f.decode(raw, 15, 11002)["status"], "ambiguous")

    def test_missing(self):
        self.assertEqual(f.decode([], 15, 0)["status"], "absent")
        self.assertEqual(f.decode([bar("10:00")], 15, 0)["status"], "incomplete")
        self.assertEqual(f.decode([bar("09:15")], 15, 0)["status"], "ambiguous")
        self.assertEqual(
            f.decode([bar("09:45"), bar("10:00", vol=0)], 15, 0)["status"], "incomplete"
        )

    def test_out_of_order(self):
        with self.assertRaises(AssertionError):
            f.decode([bar("10:00"), bar("09:45")], 15, 0)

    def test_wide(self):
        d = [10990, 11010, 10900, 11002, 30]
        raw = [bar("09:45"), bar("10:00")]
        self.assertEqual(f.reconcile(d, raw, None)["bounds"], [10900, 11010])
        self.assertEqual(f.reconcile(d, [], None)["bounds"], [10900, 11010])

    def test_separate_legs(self):
        q = [
            {
                "daily": [10000],
                "first": [10000, 10040, 9980, 10000, 10],
                "second": [10020, 10040, 10010, 10030, 8],
            }
        ] * 4
        self.assertEqual(f.evaluate(q, "worst")["gross"], -3000)
        self.assertEqual(f.evaluate(q, "oneBad")["gross"], -2000)
        self.assertEqual(
            f.evaluate(q, "lateIC")["prices"], [10020, 10000, 10020, 10000]
        )

    def test_fee(self):
        self.assertEqual(f.cost(53000, 200), 18600)
        self.assertEqual(f.calc([53000, 28580, 58070, 30100])["net"], 55001.82)

    def test_single_day_missing(self):
        ref = json.loads((ROOT / "results.json").read_text())
        self.assertEqual(
            ref["contracts"]["IF2003-20200206"]["full"][3:], [38926, 32708]
        )
        self.assertEqual(ref["contracts"]["IF2003-20200206"]["extraEnd"], 2)
        self.assertEqual(ref["contracts"]["IC1906-20190514"]["status"], "ambiguous")
        self.assertFalse(ref["rows"][0]["windows"]["cny"]["valid"])

    def test_data(self):
        records = json.loads(gzip.decompress((ROOT / "bars.json.gz").read_bytes()))
        self.assertEqual(len(records), 88)
        self.assertEqual(
            sum(len(v) for k, v in records.items() if k.endswith("-15")), 220
        )
        for v in records.values():
            for d, rows in v.items():
                self.assertTrue(all(r[0][:10].replace("-", "") == d for r in rows))

    def test_verify(self):
        a = check271.verify()
        self.assertEqual(a["runs"], 489)
        self.assertEqual(len(a["bars30"]), 28)
        for r in a["etf"].values():
            for k in r.values():
                if "net" in k:
                    self.assertAlmostEqual(
                        k["style"] + k["residual"] + k["sizing"] + k["cost"], k["net"]
                    )


if __name__ == "__main__":
    unittest.main()
