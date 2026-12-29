"""无需联网或真实收益的时点、交易与输入测试。"""
import csv
import json
import tempfile
import unittest
from pathlib import Path

import run


class TestOil(unittest.TestCase):
    def test_quarter_high_and_expiry(self):
        oil = [100] * 100
        oil[59] += 1  # 1950-12
        flags = run.breakouts(oil)
        self.assertEqual([i for i, x in enumerate(flags) if x], [19])
        self.assertEqual([t for t in range(60, 96) if run.weight(flags, t) == .5], list(range(61, 73)))
        self.assertEqual([t for t in range(60, 96) if run.weight(flags, t, 1) == .5], list(range(62, 74)))

    def test_three_year_window(self):
        oil = [100] * 100
        oil[0], oil[38], oil[41] = 110, 105, 106
        self.assertFalse(run.breakouts(oil)[12])
        self.assertTrue(run.breakouts(oil)[13])
        oil[41] = 105
        self.assertFalse(run.breakouts(oil)[13])

    def test_restart(self):
        oil = [100] * 100
        oil[59], oil[62] = 101, 102
        flags = run.breakouts(oil)
        self.assertEqual([t for t in range(60, 96) if run.weight(flags, t) == .5], list(range(61, 76)))

    def test_truncated_inputs(self):
        oil = [100 + (t * 7) % 11 + t // 17 for t in range(960)]
        flags = run.breakouts(oil)
        for lag in (0, 1):
            for t in range(60, 960):
                visible = run.breakouts(oil[:t - 1 - lag])
                self.assertEqual(run.weight(flags, t, lag), run.weight(visible, t, lag))

    def test_drift_and_cost(self):
        nav, turns = run.simulate([(.2, 0), (0, .02)], [.5, .5], .001)
        self.assertEqual(turns[0], .5)
        self.assertAlmostEqual(turns[1], 6 / 11 - .5)
        self.assertAlmostEqual(nav[-1], .9995 * 1.1 * (1 - .001 / 22) * 1.01)
        _, trades = run.simulate([(-.2, .02)] * 3, [1.] * 3, .001)
        self.assertEqual(trades, [1., 0., 0.])

    def test_inputs_and_dates(self):
        with tempfile.TemporaryDirectory() as tmp:
            folder = Path(tmp)
            oil = folder / 'oil.csv'
            oil.write_text("observation_date,WTISPLC\n" + "".join(m + "-01,1.000\n" for m in run.MONTHS))
            ff = folder / "ff-factors.json"
            rows = [[m, .4, .1] for m in run.MONTHS[60:]]
            ff.write_text(json.dumps({"rows": rows}))
            self.assertEqual(run.read_inputs(folder)[1][0], (.005, .001))
            run.main(folder, folder)
            with (folder / "nav.csv").open() as f:
                path = list(csv.DictReader(f))
            self.assertEqual(len(path), 901)
            self.assertEqual(path[0]['date'], '1950-12-31')
            self.assertEqual(path[14]['date'], '1952-02-29')
            self.assertEqual(path[-1]['date'], '2025-12-31')
            self.assertTrue(all(x['nav'] == x['bench_nav'] for x in path))
            ff.write_text(json.dumps({"rows": rows + [rows[-1]]}))
            with self.assertRaises(ValueError):
                run.read_inputs(folder)
            ff.write_text(json.dumps({"rows": rows[:-1]}))
            with self.assertRaises(KeyError):
                run.read_inputs(folder)
            oil.write_text(oil.read_text().replace("1.000", "0.000", 1))
            with self.assertRaises(ValueError):
                run.read_inputs(folder)


if __name__ == "__main__":
    unittest.main()
