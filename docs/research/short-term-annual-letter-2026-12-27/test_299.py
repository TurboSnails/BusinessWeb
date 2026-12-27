import gzip
import json
import unittest

import pandas as pd

from titles299 import HERE, chronological, classify


def record(i, d, delay, code="000001"):
    return {
        "id": str(i),
        "stamp": d + "T00:00:00+08:00",
        "code": code,
        "title": "关于" + ("延期" if delay else "") + "回复年报问询函的公告",
    }


class Labels(unittest.TestCase):
    def test_keywords(self):
        self.assertEqual(
            classify("300001", "关于深交所年度报告问询函的回复公告"), "reply"
        )
        self.assertEqual(
            classify("600001", "关于再次延迟回复上海证券交易所年报问询函的公告"),
            "delay",
        )
        self.assertEqual(
            classify("600001", "关于2019年年度报告的问询函回函公告"), "reply"
        )
        for t in [
            "半年报",
            "会计师事务所",
            "核查",
            "补充",
            "独立董事",
            "证券发行",
            "进展",
            "证监局",
        ]:
            self.assertEqual(
                classify("600001", t + "关于回复年报问询函的公告"), "exclude"
            )

    def test_time(self):
        a = [record(i, "2021-04-0" + str(i), i < 4) for i in range(1, 6)]
        self.assertEqual([z["before"] for z in chronological(a[::-1])], [0, 1, 3])
        self.assertEqual(chronological(a[:2]), chronological(a)[:2])
        self.assertEqual(chronological(a)[-1]["firstDelay"], "2021-04-01")

    def test_duplicates(self):
        d = "2022-01-04"
        self.assertEqual(
            [
                z["id"]
                for z in chronological(
                    [record(1, d, True), record(3, d, False), record(2, d, False)]
                )
            ],
            ["2"],
        )

    def test_year(self):
        z = chronological(
            [
                record(1, "2019-12-31", True),
                record(2, "2020-01-01", False),
                record(3, "2019-12-31", False, "601000"),
            ]
        )
        self.assertEqual([r["before"] for r in z], [0] * 3)


class Output(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.r = json.loads((HERE / "results.json").read_text())
        cls.e = pd.read_csv(HERE / "events.csv.gz", dtype={"code": str, "id": str})

    def test_dates(self):
        self.assertEqual(self.r["last"], "2023-09-28")
        self.assertTrue(
            (
                (self.e.date <= self.e.day)
                & (self.e.day < self.e.buy)
                & (self.e.buy < "2023-11-01")
            ).all()
        )
        self.assertFalse(self.e.duplicated(["day", "code"]).any())
        self.assertTrue(self.e[["R0", "R1", "R2", "D1", "D2"]].sum(axis=1).eq(1).all())
        self.assertTrue((self.e.R == (self.e.RS | self.e.RW)).all())

    def test_census(self):
        with gzip.open(HERE / "pages.json.gz") as f:
            pages = json.load(f)
        ids = {r["id"] for z in pages for r in z["rows"]}
        self.assertEqual(len(ids), self.r["stats"]["distinct"])
        self.assertTrue(set(self.e.id) <= ids)
        self.assertTrue(all(a == b for a, b in self.r["stats"]["years"].values()))

    def test_controls(self):
        x = self.e.dropna(subset=["style", "industry", "tape"])
        for k, v in self.r["tests"].items():
            use = x[x[k]].groupby("day").net.mean()
            self.assertEqual(len(use), v["dates"])
            self.assertAlmostEqual(use.mean(), v["net"])
            self.assertGreaterEqual(v["holm"], v["p"])
            self.assertEqual(v["watch"], v["screen"] and v["holm"] <= 0.05)

    def test_cash(self):
        ledger = pd.read_csv(HERE / "orders.csv.gz", dtype={"code": str})
        self.assertTrue((ledger.raw_open <= ledger.budgeted_limit).all())
        for k, v in self.r["tests"].items():
            log = ledger[ledger.rule == k]
            self.assertEqual(v["account"]["end_positions"], 0)
            self.assertAlmostEqual(log.pnl.sum(), v["account"]["net_profit"], 4)
            self.assertTrue(
                (log.sell > "2015-01-01").all() and (log.sell < "2023-11-01").all()
            )

    def test_sampling(self):
        proof = json.loads((HERE / "proof.json").read_text())
        self.assertEqual((proof["matched"], proof["linked"]), (20, 20))
        self.assertEqual(proof["extraGroups"], proof["matchedGroups"])
        self.assertEqual(proof["unverified"] + proof["missingEarlier"], [])
        self.assertEqual(proof["distinct"], 87)

    def test_overlap(self):
        z = pd.read_csv(HERE / "overlap.csv")
        both = z.dropna(subset=["pnl_d", "pnl_r"])
        overlap = both[(both.buy_r < both.sell_d) & (both.buy_d < both.sell_r)]
        extra = json.loads((HERE / "extra.json").read_text())
        self.assertEqual((len(z), len(both), len(overlap)), (78, 77, 59))
        for k in ("D", "R"):
            self.assertAlmostEqual(
                overlap["pnl_" + k.lower()].sum(), extra["link"]["pnl" + k]
            )
            e = self.e[self.e[k + "2"]]
            yearly = e.groupby(["year", "day"]).net.mean().groupby(level=0).mean()
            self.assertAlmostEqual(yearly.mean(), extra[k + "2"]["yearEqual"]["net"])


if __name__ == "__main__":
    unittest.main()
