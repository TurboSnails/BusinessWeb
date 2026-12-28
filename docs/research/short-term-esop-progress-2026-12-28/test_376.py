import unittest

import pandas as pd
from follow376 import compare, conflict, summary
from labels376 import asof, classify, cumulative, normalize
from study376 import assign, lib, select


def check(s, title="实施进展公告"):
    return classify(title, normalize(s))[:2]


class TextTests(unittest.TestCase):
    def test_zero(self):
        self.assertEqual(check("截至本日，计划尚未购买公司股票。"), ("Z", 0))

    def test_count(self):
        self.assertEqual(
            check("通过二级市场竞价方式累计购买公司股票５,０３０．１６万股"),
            ("B", 50301600),
        )

    def test_incomplete(self):
        for text in (
            "尚未完成购买公司股票",
            "二级市场购入股份金额500,000元",
            "二级市场拟购买公司股票不超过100万股",
            "购买公司股票300股",
            "已通过二级市场累计购买公司股票900股,总股本为99999股。尚未购买公司股票。",
        ):
            self.assertEqual(check(text)[0], "U", text)

    def test_title(self):
        self.assertEqual(check("尚未购买公司股票", "关于计划的终止公告")[0], "U")

    def test_routes(self):
        self.assertEqual(check("大宗交易和二级市场累计买入公司股票1000股")[0], "U")

    def test_done(self):
        for end in (
            "本次计划已完成购买",
            "购买公司股票已实施完毕",
            "购买完毕",
            "已进入锁定期",
        ):
            self.assertEqual(
                check("已通过二级市场购买公司股票1000股。" + end)[0], "U", end
            )

    def test_multi(self):
        self.assertEqual(
            check("二级市场累计买入公司股票1000股。累计买入2000股。")[0], "U"
        )

    def test_dates(self):
        self.assertEqual(
            asof(
                {
                    "ann_date": "2019-02-01",
                    "pdf_url": "https://static.cninfo.com.cn/finalpage/2019-02-02/1.pdf",
                }
            ),
            "2019-02-02",
        )

    def test_finished_in_body(self):
        text = "公司通过证券交易系统完成股票购买，累计购入本公司股票3100股。"
        self.assertEqual(check(text)[0], "U")

    def test_malformed_number(self):
        self.assertEqual(check("公司通过二级市场累计购买本公司股票5,43,500 股")[0], "U")

    def test_interval(self):
        self.assertFalse(cumulative("本月累计购买公司股票", 10))
        self.assertTrue(cumulative("截至公告日已持有股票", 10))


class Design(unittest.TestCase):
    def test_signal(self):
        f = pd.DataFrame(
            dict(
                cls=["Z", "B", "Z", "B"],
                prior_valid=[True, True, False, True],
                priorV=[True, False, True, True],
                other=False,
                **{k: False for k in lib.prior.RULES},
            )
        )
        out = assign(f)
        self.assertEqual(out.ZV.tolist(), [True, False, False, False])
        self.assertEqual(out.BV.tolist(), [False, False, False, True])

    def test_same_t(self):
        f = pd.DataFrame(
            {
                "cls": ["Z", "U", "B", "B"],
                "code": ["600001", "600001", "600001", "800001"],
                "t": [1, 1, 2, 2],
            }
        )
        self.assertEqual(select(f).index.tolist(), [2])

    def test_phase(self):
        self.assertFalse(conflict("第一期", "第1期"))
        self.assertTrue(conflict("第十期", "第十一期"))
        self.assertTrue(conflict("2015年度员工持股计划", "2016年员工持股计划"))

    def go(self, days, labels):
        g = pd.DataFrame(
            {
                "date": pd.to_datetime(days, unit="D"),
                "title": "第一期",
                "comparable": True,
                "qty": days,
                "cls": labels,
            }
        )
        return compare(g.iloc[0], g)[0]

    def test_window(self):
        self.assertEqual(self.go([0, 45], ["Z", "C"]), "up")
        self.assertEqual(self.go([0, 46], ["Z", "C"]), "absent")

    def test_unknown(self):
        self.assertEqual(self.go([0, 1, 2], ["Z", "U", "C"]), "unparsed")
        self.assertEqual(self.go([0, 1, 1], ["Z", "B", "C"]), "multiple")
        self.assertEqual(self.go([0, 0, 1], ["Z", "B", "C"]), "same_day")

    def test_cluster(self):
        f = pd.DataFrame(
            {
                "code": ["1", "1", "2", "2"],
                "priorV": [True, False] * 2,
                "outcome": ["up", "flat", "absent", "flat"],
            }
        )
        r = summary(f)
        self.assertEqual(r["bounds"], [0.5, 1])
        self.assertEqual(r["ci"], [1, 1])
        self.assertTrue(7000 < r["valid"] < 8000)


if __name__ == "__main__":
    unittest.main()
