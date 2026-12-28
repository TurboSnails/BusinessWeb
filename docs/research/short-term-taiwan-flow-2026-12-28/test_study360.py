import json
import unittest

import numpy as np
import pandas as pd
import study360 as s
from render360 import render


def sample():
    a = {
        k: np.full((20, 8), v, dtype=float)
        for k, v in {
            "o": 100,
            "c": 100,
            "h": 102,
            "l": 98,
            "vol": 1e6,
            "amt": 1e8,
            "pre": 0,
            "ref": 0,
            "base": 0,
            "F": -1,
            "T": 1,
            "D": 0,
            "A": 0,
        }.items()
    }
    return np.arange(20250101, 20250121), np.arange(1100, 1108), a


class Rules(unittest.TestCase):
    def test_tie_and_categories(self):
        dates, codes, a = sample()
        a["T"][6:10, :2] = 0
        a["T"][10, 2] = 0
        a["F"][:, 3] = 0
        x = s.universe(dates, codes, a)
        for rule, expect in zip(
            "ABCD",
            [[0, 1, 3, 4, 5], [0, 1], [3, 4, 5, 6, 7], [4, 5, 6, 7]],
            strict=True,
        ):
            self.assertEqual(
                s.rank_day(x.iloc[::-1], rule).code.tolist(), [1100 + i for i in expect]
            )
        a = s.tickets(x)
        self.assertTrue((a.loc[a.rule == "A", "control"] == 1102).all())
        self.assertTrue((a.loc[a.rule == "D", "control"] == 1100).all())

    def test_signal_cannot_see_future(self):
        dates, codes, a = sample()
        x = s.tickets(s.universe(dates, codes, a))
        for k in ("o", "c", "T", "F", "amt"):
            a[k][11:, 0:4] = np.nan
        y = s.tickets(s.universe(dates, codes, a))
        self.assertTrue(y[y.code < 1104].further.isna().all())
        self.assertTrue(y[y.code < 1104].skip.all())
        subset = ["rule", "date", "rank", "code", "control", "money", "week"]
        pd.testing.assert_frame_equal(x[subset], y[subset])

    def test_missing_and_boundary(self):
        dates, codes, a = sample()
        a["T"][0, 0] = np.nan
        a["F"][1, 1] = np.nan
        a["pre"][1, 2] = 98
        a["vol"][0, 3] = 0
        a["amt"][:, 4] = 5e7
        a["amt"][:, 5] = 5e7 - 1
        a["c"][10, 6] = a["h"][10, 6] = 110.1
        a["c"][10, 7] = a["h"][10, 7] = 110.11
        self.assertEqual(s.universe(dates, codes, a).code.tolist(), [1100, 1104, 1106])

    def test_limit_slip_and_corporate_action(self):
        dates, codes, a = sample()
        a["o"][11, 0] = 109
        a["o"][16, 1] = 91
        a["o"][16:19, 2] = 90
        a["pre"][16, 3] = 100
        a["ref"][16, 3] = a["base"][16, 3] = a["o"][16, 3] = 95
        x = s.universe(dates, codes, a)
        self.assertEqual(x.iloc[0].net, 0)
        self.assertEqual(x.iloc[1].exit, 17)
        self.assertTrue(x.iloc[2].loss)
        self.assertEqual(x.iloc[2].net, -100)
        self.assertAlmostEqual(x.iloc[3].gross, 0)
        self.assertAlmostEqual(
            x.iloc[3].net, 100 * (0.999 * 0.995575 / 1.001 / 1.001425 - 1)
        )
        self.assertLess(x.iloc[3].stress, x.iloc[3].net)

    def test_empty_day_counts_for_trades_only(self):
        dates, codes, a = sample()
        x = s.tickets(s.universe(dates, codes, a))
        x = x.loc[x.rule == "D"]
        frames = [
            x.assign(date=20250101 + j, net=j + 1, main=j + 1) for j in range(1, 12)
        ]
        m, d = s.summarize(pd.concat(frames), dates[:12], s.weights(12))
        self.assertEqual(d.iloc[0].net, 0)
        self.assertTrue(np.isnan(d.iloc[0].main))
        self.assertEqual(m["active"], 11)
        self.assertAlmostEqual(m["main"], 7)
        self.assertAlmostEqual(m["net"], 77 / 12)
        self.assertAlmostEqual(m["trim"], 5.5)

    def test_block_centering(self):
        w = s.weights(25)
        self.assertEqual(w.shape, (49999, 25))
        self.assertTrue(np.all(w.sum(axis=1) == 25))
        x = np.arange(25, dtype=float)
        x[::4] = np.nan
        fit = s.base.estimate(x, w)
        self.assertEqual(fit["diff"], np.nanmean(x))
        self.assertGreater(fit["t"], 3)
        self.assertEqual(fit["p"], 1 / 50000)

    def test_gate_requires_all_periods(self):
        main = {
            "passes": True,
            "paired": 60,
            "pairs": 200,
            "main": 0.3,
            "t": 3,
            "quarters": [0.1, 0.1],
            "trim": 0.1,
        }
        self.assertTrue(s.passed([main] * 3, main, 0.05))
        self.assertFalse(s.passed([main, {"passes": False}, main], main, 0.05))
        self.assertFalse(s.passed([main] * 3, dict(main, quarters=[0.2, 0]), 0.01))
        self.assertFalse(s.passed([main] * 3, main, 0.0501))


class Artifacts(unittest.TestCase):
    def test_run(self):
        stats, t, d = s.run()
        self.assertEqual(json.loads((s.HERE / "results.json").read_text()), stats)
        self.assertEqual((s.HERE / "orders.csv.gz").read_bytes(), s.snapshot(t))
        self.assertEqual((s.HERE / "days.csv.gz").read_bytes(), s.snapshot(d))
        self.assertFalse(t.duplicated(["segment", "date", "code", "rule"]).any())
        self.assertEqual(len(d), 4 * (97 + 108 + 76))
        self.assertEqual(d[(d.date == 20251007) & (d.rule == "D")].orders.item(), 0)
        for seg, p in s.SEGMENTS.items():
            self.assertTrue(p.exists())
            rows = t[t.segment == seg]
            check = json.loads((s.HERE / "checks.json").read_text())[seg]["check"]
            self.assertEqual(len(rows), check["rows"])
            self.assertEqual(int(rows.matched.sum()), check["paired"])
            self.assertLess(check["largestError"], 1e-9)

    def test_source(self):
        source = json.loads((s.HERE / "source.json").read_text())
        daily = pd.read_csv(s.HERE / "panel.csv.gz")
        self.assertEqual(len(source), 241)
        self.assertEqual(source["full20250407"]["verifiedRows"], 908)
        self.assertEqual(daily.date.nunique(), 116)
        self.assertEqual(
            len(set(daily.date) & {20250611, 20250612, 20250613, 20250616, 20250617}), 5
        )
        for date, v in daily.groupby("date"):
            self.assertEqual(len(v), source[f"p{date}"]["rows"])
            self.assertEqual(v["T"].isna().sum(), source[f"p{date}"]["missing"])
            self.assertTrue((v.F + v["T"] + v.D - v.A).dropna().eq(0).all())

    def test_report(self):
        report, chart = render()
        self.assertEqual((s.HERE / "RESULTS.md").read_text(), report)
        self.assertEqual((s.HERE / "viewer.html").read_text(), chart)
        self.assertNotIn("__", report)
        self.assertNotIn("__DATA__", chart)


if __name__ == "__main__":
    unittest.main()
