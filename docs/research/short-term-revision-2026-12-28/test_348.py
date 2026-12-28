import json
import unittest

import pandas as pd
from classify348 import HERE, classify, identify
from docs348 import allowed
from earnings348 import gap
from study348 import TESTS, assign, dedup


def document(old, new):
    return (
        "股票代码:002001"
        + ("其他文字" * 26)
        + "前次业绩预告情况归属于上市公司股东的净利润"
        + old
        + "。3、修正后的预计业绩项目本报告期上年同期归属于上市公司股东的净利润"
        + new
        + "二、预审计情况"
    )


def kind(old, new):
    return identify("002001", document(old, new))["kind"]


class Revision(unittest.TestCase):
    def test_declining_growth(self):
        self.assertEqual(
            kind(
                "变动幅度30%至70%,预计在6,600万元至9,100万元",
                "比上年同期增长:12%-15%盈利:4,069.30万元盈利:4600万元–6080万元",
            ),
            "down",
        )

    def test_loss(self):
        self.assertEqual(
            kind("亏损4,000万元至5,500万元", "亏损:2,000万元-1,500万元盈利:123万元"),
            "up",
        )
        self.assertEqual(
            kind("为-3,050万元至-2,525万元", "亏损:4,000万元—6,000万元"), "down"
        )
        self.assertEqual(kind("亏损1000~1400万元", "盈利300万元至450万元"), "up")

    def test_both(self):
        s = document(
            "盈利:5500万元-8000万元",
            "盈利:5500万元-8000万元盈利:3300万元–4800万元盈利:29315.86万元扣除非经常性损益后的净利润1700万元-2500万元",
        ).replace("上年同期", "上年同期原预计最新预计")
        r = identify("002001", s)
        self.assertTrue(r["columns"])
        self.assertEqual(r["kind"], "down")
        self.assertEqual(
            identify("002001", s.replace("5500万元", "5600万元", 1))["kind"], "columns"
        )

    def test_reject(self):
        for old in [
            "净利润增长10%至20%",
            "-600万元至500万元",
            "100万元",
            "增长500万元至600万元",
        ]:
            self.assertEqual(kind(old, "盈利1100万元至1500万元"), "before")
        self.assertEqual(identify("600001", document("", ""))["kind"], "code")
        self.assertEqual(kind("100万元至200万元", "扣非100万元至300万元"), "after")

    def test_no_touch(self):
        self.assertEqual(classify([0, 100], [100, 150])["kind"], "overlap")
        self.assertEqual(classify([-1, 5], [2, 8])["kind"], "overlap")

    def test_filter(self):
        self.assertTrue(allowed("002001", "2019年度业绩预告修正公告"))
        for k in ["补充", "更正", "风险提示", "致歉"]:
            self.assertFalse(allowed("002001", "2019年度业绩预告修正公告" + k))
        self.assertFalse(allowed("900999", "业绩预告修正公告"))

    def test_duplicate(self):
        d = pd.DataFrame(
            {
                "code": ["a", "a", "a", "b", "b"],
                "t": [3] * 5,
                "date": [1, 2, 2, 1, 2],
                "id": [1, 3, 2, 4, 5],
                "kind": ["missing", "up", "up", "down", "up"],
            }
        )
        z = dedup(d)
        self.assertEqual(z.id.tolist(), [2, 4])
        self.assertEqual(z.conflict.tolist(), [False, True])

    def test_cutoff(self):
        x = pd.DataFrame(
            {
                "known": [True, True],
                "conflict": [False, False],
                "kind": ["up", "down"],
                "relative": [0.0, 0.003],
                "prior_valid": [True, False],
                "priorV": [True, True],
            }
        )
        for col in ["other", *"ARWGFU"]:
            x[col] = True
        a = assign(x)
        self.assertEqual([k for k in TESTS if a.loc[0, k]], ["U", "UW", "UV"])
        self.assertEqual([k for k in TESTS if a.loc[1, k]], ["D", "DS"])

    def test_range_gap(self):
        self.assertEqual(gap(2, 1, 3), 0.0)
        self.assertEqual(gap(-7, -5, -2), 2.0)
        self.assertEqual(gap(0, -5, -2), 2.0)

    def test_pdf_repairs(self):
        import gzip

        from repair348 import correct

        load = lambda f: json.loads(gzip.decompress((HERE / f).read_bytes()))
        before = load("classified.json.gz")
        after = load("corrected.json.gz")
        self.assertEqual([correct(x) for x in before], after)
        changed = [(a, b) for a, b in zip(before, after, strict=True) if a != b]
        self.assertEqual(len(changed), 12)
        self.assertTrue(all(a["sha256"] == b["sha256"] for a, b in changed))
        d = {b["id"]: b for _, b in changed}
        self.assertEqual(d["1205817487"]["kind"], "down")
        self.assertEqual(d["1207252998"]["kind"], "overlap")
        self.assertEqual(d["1205155680"]["kind"], "crossZero")
        self.assertEqual(d["1200590166"]["kind"], "up")

    @unittest.skipUnless((HERE / "results.json").exists(), "requires offline study")
    def test_integration(self):
        r = json.loads((HERE / "results.json").read_text())
        e = pd.read_csv(HERE / "events.csv.gz")
        self.assertEqual(list(r["tests"]), TESTS)
        self.assertTrue(
            e.id.is_unique and (e.buy > e.day).all() and (e.day >= e.date).all()
        )
        self.assertTrue((e.day < "2023-11-01").all())
        for k, t in r["tests"].items():
            self.assertEqual(t["n"], int(e[k].sum()))
            self.assertTrue(t["matched"] <= t["n"])
            self.assertTrue(t["holm"] >= t["p"])

    def test_errata(self):
        c = json.loads((HERE / "contribution.json").read_text())
        self.assertEqual(len(c["edits"]), 12)
        self.assertEqual(c["changed"], ["1200590166", "1205817487"])
        self.assertEqual(len((HERE / "CHECK.md").read_text().split("|方向互换|")), 3)
        for e in c["edits"]:
            self.assertIn(e["path"], (HERE / "CHECK.md").read_text())
            self.assertEqual(e["signalBefore"], e["signalAfter"])
            if e["id"] in c["changed"]:
                self.assertEqual({e["before"][-1], e["after"][-1]}, {"up", "down"})


if __name__ == "__main__":
    unittest.main()
