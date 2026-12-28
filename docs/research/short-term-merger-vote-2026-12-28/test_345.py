import gzip
import json
import unittest
from types import SimpleNamespace
from unittest.mock import patch

import numpy as np
import pandas as pd
from official345 import extract
from study345 import TESTS, base, dedup, flags, prepare
from vote345 import HERE, allowed, titles, vote

T = "发行股份购买资产获得证监会并购重组委审核通过暨公司股票复牌的公告"


class Rules(unittest.TestCase):
    def test_title(self):
        self.assertTrue(allowed("600001", T))
        for text in ("前次", "回复", "补充", "后续", "继续推进"):
            self.assertFalse(allowed("600001", text + T))
        self.assertFalse(allowed("900001", T))

    def test_condition(self):
        self.assertEqual(vote(T, "中国证监会无条件通过"), "U")
        self.assertEqual(vote(T, "中国证监会有 条件通过"), "C")
        self.assertEqual(vote(T, "中国证监会审核通过"), "G")
        self.assertEqual(vote(T, "中国证监会未获得核准通过"), "F")

    def test_conflicts_and_exchange(self):
        self.assertEqual(vote(T, "中国证监会有条件通过，无条件通过"), "conflict")
        self.assertEqual(
            vote("深圳证券交易所并购重组委审核通过", "中国证监会审核通过"), "venue"
        )

    def test_ambiguity(self):
        z = pd.DataFrame(
            {
                "code": ["000001"] * 4,
                "t": [1, 1, 2, 2],
                "date": [3, 2, 3, 3],
                "kind": list("UUBC"),
                "id": ["a", "b", "c", "d"],
            }
        )
        self.assertEqual(dedup(z).id.tolist(), ["b"])

    def test_overlap(self):
        z = flags(
            pd.DataFrame(
                {
                    "kind": list("UCGFF"),
                    "V": [True, False, True, True, False],
                    "intra": [0, 0.1, -0.1, 0, 0.002],
                }
            )
        )
        self.assertEqual(z[TESTS].sum().tolist(), [3, 1, 1, 2, 2, 1])

    def test_official(self):
        doc = "现将会议审核结果公告如下：一、审核结果甲乙股份有限公司（发行股份购买资产）获有条件通过丙丁股份有限公司未获通过二、审核意见甲乙股份有限公司无条件通过"
        self.assertEqual(
            extract(doc), [["甲乙股份有限公司", "C"], ["丙丁股份有限公司", "F"]]
        )

    def test_archive(self):
        rows, stats = titles()
        self.assertTrue(
            all(a == b for z in stats["counts"].values() for a, b in z.values())
        )
        self.assertEqual(len({r["id"] for r in rows}), len(rows))
        self.assertTrue(
            all(r["date"] < "2023-02-17" and r["stamp"][:10] <= r["date"] for r in rows)
        )

    def test_resume_on_last_allowed_day(self):
        dates = pd.bdate_range("2015-01-01", periods=160)
        m = SimpleNamespace(days=dates, codes=pd.Index(["000001", "000002"]), last=159)
        ts = dates[70].date().isoformat()
        source = pd.DataFrame(
            [
                {
                    "id": str(i),
                    "date": ts,
                    "code": code,
                    "stamp": ts + "T00:00:00",
                    "path": "finalpage/" + ts + "/x",
                    "kind": "U",
                }
                for i, code in enumerate(m.codes)
            ]
        )
        v = np.ones((len(dates), 2))
        v[70:80] = np.nan
        v[80, 1] = np.nan
        with patch("study345.source", return_value=(source, {})):
            z, stats = prepare(m, v)
        self.assertEqual(stats["noSession"], 1)
        self.assertEqual(z.iloc[0].day, dates[80])
        self.assertEqual(z.iloc[0].buy, dates[81])

    def test_controls(self):
        q = base.benchmark(
            np.array([0] * 6 + [1] * 4), np.array([False] + [True] * 9), np.arange(10)
        )
        self.assertEqual(q[0], 3)
        self.assertTrue(np.isnan(q[9]))


class Artifacts(unittest.TestCase):
    def test_histories(self):
        e = pd.read_csv(HERE / "events.csv.gz")
        self.assertTrue((e.prev < e.date).all())
        self.assertTrue(((e.day >= e.date) & (e.buy > e.day)).all())
        self.assertFalse(e.duplicated(["day", "code"]).any())
        np.testing.assert_allclose((e.gap + 1) * (e.intra + 1), e.ret + 1, atol=1e-10)
        self.assertEqual(int(e.A.sum() + e.F.sum()), len(e))

    def test_ledger(self):
        r = json.loads((HERE / "results.json").read_text())["tests"]
        self.assertEqual(list(r), TESTS)
        for row in r.values():
            self.assertGreaterEqual(row["holm"], row["p"])
            self.assertEqual(row["account"]["end_positions"], 0)

    def test_cross(self):
        cross = json.loads(gzip.decompress((HERE / "cross.json.gz").read_bytes()))
        self.assertEqual(len({r["id"] for r in cross}), len(cross))
        self.assertTrue(all(-1 <= r["gap"] <= 10 for r in cross))
