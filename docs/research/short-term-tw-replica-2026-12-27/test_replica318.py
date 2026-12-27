import json
import tempfile
import unittest
from pathlib import Path

import numpy as np
import pandas as pd
from check318 import PRIOR, contrast, engine, spaced
from run318 import events


def sides():
    x = pd.DataFrame({"date": np.repeat(np.arange(20), 2)})
    for k in "FTDA":
        x[k] = 10
        x["two" + k] = True
        x["next" + k] = 1
    x["twoB"] = True
    x["share"] = 0.5
    return x, x.copy()


class Cases(unittest.TestCase):
    def test_calendar_gap_per_stock(self):
        x = pd.DataFrame({"t": [10, 11, 24, 25, 26, 40], "code": [1, 2, 1, 1, 2, 1]})
        self.assertEqual(spaced(x), [0, 1, 3, 4, 5])

    def test_date_weight_and_zeros(self):
        x, y = sides()
        x.loc[1, "A"] = 0
        x.loc[2:3, "A"] = 0
        x.loc[3, "nextA"] = np.nan
        y.loc[2, "nextA"] = np.nan
        z = contrast(x, y, np.arange(20), engine.weights(20))
        self.assertAlmostEqual(z["A"]["diff"], -7.5)
        self.assertEqual(z["nextA"]["days"], 19)
        self.assertEqual(z["nextA"]["n"], 38)
        self.assertEqual(z["continue"]["n"], 37)

    def test_prior_and_followup_both_sides(self):
        x, y = sides()
        x.loc[0, "nextA"] = -1
        y.loc[1, "nextA"] = -1
        y.loc[1, "A"] = -1
        x.loc[2, "A"] = 0
        x.loc[3, "nextA"] = 0
        z = contrast(x, y, np.arange(20), engine.weights(20))
        self.assertEqual(z["continue"]["n"], 38)
        self.assertAlmostEqual(z["continue"]["diff"], -10)
        self.assertAlmostEqual(z["nextA"]["diff"], -2.5)

    def test_two_halves_and_share(self):
        x, y = sides()
        x.loc[0, "twoA"] = False
        x.loc[0, "share"] = -3.5
        z = contrast(x, y, np.arange(20), engine.weights(20))
        self.assertEqual(z["A"]["diff"], 0)
        self.assertAlmostEqual(z["twoA"]["diff"], -2.5)
        self.assertAlmostEqual(z["share"]["diff"], -0.1)

    def test_ex_dates(self):
        r = [
            "114年07月01日",
            "2330",
            "",
            102,
            100,
            "",
            "",
            "",
            "",
            99.5,
            "",
            "2330,20250701",
        ]
        days = {"20250701"}
        self.assertEqual(
            events({"data": [r]}, days)[("20250701", "2330")], [102, 100, 99.5]
        )
        with self.assertRaises(AssertionError):
            events({"data": [r, r]}, days)
        with self.assertRaises(AssertionError):
            events({"data": [r]}, {"20250702"})

    def test_reproduce_l266(self):
        with tempfile.TemporaryDirectory() as d:
            tmp = Path(d)
            (tmp / "panel.csv.gz").write_bytes((PRIOR / "panel.csv.gz").read_bytes())
            engine.main(tmp)
            for file in ("pairs.csv.gz", "signals.csv.gz", "daily.csv.gz"):
                pd.testing.assert_frame_equal(
                    pd.read_csv(tmp / file), pd.read_csv(PRIOR / file)
                )
            a, b = [json.loads((p / "results.json").read_text()) for p in (tmp, PRIOR)]
            for k, r in a["rules"].items():
                old = b["rules"][k]
                for key in ("n", "days", "diff", "early", "late", "holm", "watch"):
                    self.assertAlmostEqual(r[key], old[key])


if __name__ == "__main__":
    unittest.main()
