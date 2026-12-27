import unittest

import numpy as np
import pandas as pd

from coverage295 import merge
from preview295 import first, flags, prior, reason


class TestPreview(unittest.TestCase):
    def test_title(self):
        self.assertEqual(reason("600000", "关于公司 2021 年 度业绩 预增公告"), "ok")
        self.assertEqual(reason("600000", "业绩预告"), "words")
        self.assertEqual(reason("920000", "业绩预增"), "market")

    def test_update(self):
        for x in ("业绩预增公告之更正", "业绩预增快报", "关于业绩预增的监管问询"):
            self.assertEqual(reason("300002", x), "excluded")

    def test_first(self):
        rows = pd.DataFrame(
            {
                "code": ["000002"] * 4,
                "date": pd.to_datetime(
                    ["2021-01-23", "2021-01-10", "2021-01-10", "2021-04-15"]
                ),
                "id": ["1", "9", "8", "7"],
            }
        )
        self.assertEqual(first(rows).id.tolist(), ["8", "7"])

    def test_cut(self):
        group = flags(
            np.array([1, 1, 4, 7, 10]),
            np.array([15, 16, 15, 16, 16]),
            np.array([0, 1, -1, 0, 1]),
        )
        self.assertEqual(
            [list(np.where(x)[0]) for x in group.values()],
            [[0, 1], [0], [1], [], [0], [1], [], [2], [3], [4]],
        )

    def test_same_day_price_neighbors(self):
        x = np.array(
            [[0.0] * 5, [0.015, 0, 0, 0, 0], [0.0151, 0, 0, 0, 0], [0.001, 0, 0, 0, 0]]
        )
        self.assertEqual(
            prior.choose(x, 0, np.array([False, True, True, True])).tolist(), [3, 1]
        )

    def test_cash_on_failed_buy(self):
        from engine import Engine

        class Tape:
            days = range(50)
            last = 49
            buy = np.zeros((50, 1), bool)
            next_sell = np.arange(50)[:, None]
            o = slip = close_ff = np.ones((50, 1))
            rb = rs = np.full(50, 0.01)

        gross, net, _, status = Engine.legs(Tape(), 1, np.array([0]), 12)
        self.assertEqual((gross[0], net[0], status[0]), (0, 0, 1))

    def pair(self):
        x = {
            "code": "000001",
            "stamp": "2021-01-10T00:00:00",
            "id": "1",
            "path": "a",
            "title": "业绩预增",
        }
        y = {**x, "id": "2", "stamp": "2021-01-11T00:00:00"}
        a = {"a": "2021-01-01", "b": "2021-01-10", "rows": [x]}
        b = {"a": "2021-01-11", "b": "2021-01-31", "rows": [y]}
        return x, y, a, b

    def test_union_missing(self):
        x, y, a, b = self.pair()
        self.assertEqual(
            [p["rows"] for p in merge([a], [dict(a, rows=[]), b])], [[x], [y]]
        )

    def test_union_same(self):
        x, y, a, b = self.pair()
        self.assertEqual([p["rows"] for p in merge([a, b], [a, b])], [[x], [y]])

    def test_conflict(self):
        x, _, a, _ = self.pair()
        with self.assertRaises(AssertionError):
            merge([a], [dict(a, rows=[dict(x, title="更正")])])
