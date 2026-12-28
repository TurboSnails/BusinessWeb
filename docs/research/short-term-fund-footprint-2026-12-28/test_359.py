import hashlib
import json
import unittest

import numpy as np
import pandas as pd

import study359 as s


class FundFootprint(unittest.TestCase):
    def test_dates(self):
        self.assertEqual(
            (len(s.DATES), s.DATES[0], s.DATES[-1]), (26, "2010-12-31", "2023-06-30")
        )
        self.assertEqual(s.DATES[14], "2017-12-31")

    def frame(self):
        x = pd.DataFrame({"early": [1, 2, 3, np.nan, 5]})
        for name in ["begin", "end", "next"]:
            for k, v in {"ok": True, "shares": 100, "count": 9, "stake": 1.0}.items():
                x[name + "_" + k] = v
        x["end_ok"] = pd.Series([True, None, False, True, True], dtype=object)
        x.loc[1, ["end_shares", "end_count", "end_stake"]] = np.nan
        x.loc[0, ["end_stake", "end_shares"]] = [1.1, 110]
        x.loc[4, "end_stake"] = 1.2
        return x

    def test_absent_is_not_invalid(self):
        x = self.frame()
        self.assertEqual(list(s.sample(x, "current").index), [0, 4])
        z = s.sample(x, "zero")
        self.assertEqual(list(z.index), [0, 1, 4])
        self.assertEqual(z.loc[1, "bstake"], 0)
        self.assertEqual(z.loc[1, "astake"], 1)

    def test_threshold_and_share_change(self):
        x = self.frame()
        self.assertEqual(list(s.sample(x, "stable").index), [0])
        a = s.sample(x, "current")
        self.assertEqual(list(a.large), [0.0, 100.0])
        self.assertEqual(list(a.increase), [100.0, 100.0])

    def test_next_does_not_require_previous_stake(self):
        x = self.frame()
        x["begin_ok"] = False
        self.assertTrue(s.sample(x, "current").empty)
        a = s.sample(x, "next")
        self.assertEqual(list(a.index), [0, 4])
        self.assertEqual(list(a.astake), [1.1, 1.2])
        self.assertEqual(list(a.bstake), [1.0, 1.0])

    def test_known_difference(self):
        z = pd.DataFrame(
            {"industry": np.repeat(np.arange(3), 20), "hit": np.tile([False, True], 30)}
        )
        for k in ["recent", "astake", "cap", "early", "pos", "neg"]:
            z[k] = np.repeat(np.arange(30), 2)
        for k in ["increase", "change", "large", "breadth"]:
            z[k] = z.industry * 100 + z.hit * 2
        r = s.fit(z)
        self.assertAlmostEqual(r["increase"], 2.0)

    def test_equal_period_weight(self):
        r = s.summary(
            [
                {"n": n, "hits": 2, "raw": float(x)}
                for n, x in [(4, 4), (100, 1), (12, -2)]
            ]
        )
        self.assertEqual(r["n"], 116)
        self.assertEqual(r["raw"], 1)
        self.assertEqual(r["positive"], 2)
        self.assertEqual(r["omit"], [-0.5, 2.5])

    def test_daily_file(self):
        a = json.loads((s.HERE / "daily.json").read_text())
        self.assertEqual(
            a["sha256"],
            hashlib.sha256((s.HERE / "trades.csv.gz").read_bytes()).hexdigest(),
        )
        self.assertEqual(a["rows"], 42918)
        self.assertEqual(a["hits"], 3935)

    def test_replication(self):
        data = json.loads((s.HERE / "results.json").read_text())
        self.assertEqual(json.loads(json.dumps(s.run())), data)
        self.assertEqual(len(data["rows"]), 25)
        self.assertNotIn("next", data["rows"][-1])
        self.assertEqual(data["totals"]["next"]["periods"], 24)
        self.assertEqual(data["totals"]["trade"]["n"], 42918)
        np.testing.assert_allclose(
            [v["current"]["increase"] for v in data["rows"]],
            json.loads((s.HERE / "betas.json").read_text()),
            atol=1e-9,
        )

    def test_report(self):
        from render359 import render

        for name, text in zip(("RESULTS.md", "viewer.html"), render()):
            self.assertEqual(text, (s.HERE / name).read_text())
            self.assertNotIn("__DATA__", text)


if __name__ == "__main__":
    unittest.main()
