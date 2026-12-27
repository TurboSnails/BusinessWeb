import unittest
from collections import Counter
from datetime import date

import numpy as np
import pandas as pd

import detail289 as d
import fetch289 as f
import seats289 as s
import verify289 as v


class Cases(unittest.TestCase):
    def frame(self):
        why = "日涨幅偏离值达到7%的前5只证券"
        return pd.DataFrame(
            [
                ["org", "000100", "2012-06-01", why, 10, 100, 30, 10, 20],
                ["all", "000100", "2012-06-01", why, 10, 100, 41, 56, -15],
            ],
            columns=[
                "kind",
                "code",
                "day",
                "why",
                "close",
                "amount",
                "buy",
                "sell",
                "net",
            ],
        ).astype({k: float for k in ["close", "amount", "buy", "sell", "net"]})

    def test_single_day(self):
        self.assertEqual(s.reason("日换手率达到20%的前三只证券"), 3)
        self.assertEqual(
            s.reason("连续三个交易日内收盘价格涨幅偏离值累计达到20%的证券"), -1
        )
        self.assertEqual(s.reason("无价格涨跌幅限制的证券"), -1)
        self.assertEqual(s.reason("退市整理的证券"), -1)
        self.assertEqual(s.reason(None), -1)

    def test_direction_preserved(self):
        _, p, _ = s.combine(self.frame())
        self.assertEqual(p.boardNet.tolist(), [-15])
        self.assertEqual(p.orgNet.tolist(), [20])

    def test_neutral_or_no_disclosure(self):
        frame = self.frame()
        frame.loc[0, ["buy", "sell", "net"]] = [10.01, 10, 0.01]
        for z in [frame.iloc[1:], frame]:
            listed, p, _ = s.combine(z)
            self.assertTrue(p.empty)
            self.assertEqual(len(listed), 1)

    def test_reason_conflicts(self):
        original = self.frame()
        alt = self.frame().assign(why="日振幅值达到15%的前5只证券")
        _, p, _ = s.combine(pd.concat([original, alt], ignore_index=True))
        self.assertEqual(p.type.tolist(), [0])
        alt.loc[1, ["sell", "net"]] = [50, -9]
        _, p, _ = s.combine(pd.concat([original, alt], ignore_index=True))
        self.assertTrue(p.empty)

    def test_amounts(self):
        for key, x in [
            ("net", 20.03),
            ("amount", 102),
            ("close", 10.01),
            ("sell", np.nan),
        ]:
            z = self.frame()
            z.loc[0, key] = x
            self.assertTrue(s.combine(z)[1].empty)

    def test_union(self):
        common = (1, True, 85, 30)
        b = Counter({common: 2, (2, False, 90, 50): 1})
        sell = Counter({common: 1, (3, False, 20, 90): 1})
        self.assertEqual(
            d.measure(b, sell, True), {"union": 110, "direct": 165, "top": 140}
        )
        self.assertEqual(d.measure(b, sell, False)["union"], 80)

    def test_matching(self):
        sample = pd.DataFrame(
            {
                "P0": [True] + [False] * 7,
                "board": [True] * 5 + [False] * 3,
                "code": ["60000" + str(i) for i in range(8)],
                "ret1": [0, 0.01, 0.01, 0.02, 0, 0, 0, 0.021],
                "ret10": [0, 0, 0, 0.05, 0.05, 0, 0, 0],
            }
        ).assign(
            year=2019,
            candle=1,
            sign=1,
            venue="SH",
            kind=0,
            base0=True,
            day="2019-05-06",
        )
        self.assertEqual(s.compare(sample, "0").tolist(), [[0, 5, 6, 1, 2, 4]])
        self.assertEqual(s.compare(sample, "0", True).size, 0)
        self.assertEqual(v.controls(sample, "0"), {0: [5, 6, 1, 2, 4]})

    def test_candle(self):
        vols = [10, 5, 20, 6, 22, 4, 18, 7, 20, 5, 19]
        signs = [1, -1, 1, -1, 1, -1, 1, -1, 1, -1, 1]
        self.assertEqual(v.pattern(vols, signs), (True, True, True, True))
        self.assertEqual(v.pattern([0] + vols[1:], signs), (True, True, False, False))
        self.assertEqual(v.pattern(vols[:-1] + [5], signs)[:2], (True, False))

    def test_random_crosscheck(self):
        rng = np.random.default_rng(289)
        n = 1000
        sizes = rng.integers(0, 80, size=(11, n))
        signs = rng.integers(-1, 2, size=(11, n))
        masks, groups = s.base.patterns(
            np.where(sizes == 0, np.nan, sizes), signs, np.ones((60, n))
        )
        for i in range(n):
            self.assertEqual(
                v.pattern(sizes[:, i].tolist(), signs[:, i].tolist()),
                (groups[0][i], masks[0][i], groups[2][i], masks[2][i]),
            )

    def test_bounds(self):
        with self.assertRaises(AssertionError):
            f.get("org", date(2023, 8, 15), date(2023, 11, 1), 1)
        self.assertLess(f.END, date(2023, 11, 1))
