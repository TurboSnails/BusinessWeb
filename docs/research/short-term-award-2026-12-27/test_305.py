import gzip
import json
import unittest
from hashlib import sha256
from pathlib import Path

import numpy as np
import pandas as pd

from award305 import chronological, digest, flags
from strict305 import strict_ratio
from titles305 import HERE, classify, effective, ratio


def record(i, stage, d, grid=False, code="600001"):
    return {"id": str(i), "code": code, "kind": stage, "date": d, "grid": grid}


class Logic(unittest.TestCase):
    def test_stage(self):
        for title in ("中标公示", "预中标的提示性公告", "中标候选人公示"):
            self.assertEqual(classify("000001", title), "candidate")
        self.assertEqual(classify("000001", "收到《中标通知书》公告"), "notice")
        for title in ("更正中标", "中标通知书暨签署合同", "股东减持", "取消中标"):
            self.assertEqual(classify("688001", title), "exclude")
        self.assertEqual(classify("510300", "中标公示"), "market")

    def test_ratios(self):
        self.assertEqual(
            ratio("占公司 2020 年度营业收入的12.34％，占公司2021年度营业收入的50%"),
            12.34,
        )
        self.assertEqual(ratio("占最近一期经审计的营业总收入约为10%"), 10.0)
        self.assertIsNone(ratio("占公司2021年半年度营业收入的55%"))
        self.assertIsNone(ratio("占公司2019年净利润的16%"))
        self.assertIsNone(ratio("去年营业收入增长5%"))

    def test_repeated(self):
        text = "2012年中标总价为55278.62万元，占公司2012年铁塔类业务销售收入的比重为111.14%。此次中标金额为1741.05万元，占公司2012年营业收入的2.91%。"
        self.assertEqual(ratio(text), 111.14)
        self.assertEqual(strict_ratio(text), 2.91)
        self.assertIsNone(
            strict_ratio(text + "另中标12万元，占公司2012年营业收入的0.1%。")
        )
        self.assertIsNone(
            strict_ratio("已累计中标112万元，占公司2012年营业收入的1.1%。")
        )

    def test_path(self):
        self.assertEqual(
            effective(
                {"path": "finalpage/2020-05-02/77.PDF", "stamp": "2020-05-01T23:17:00"}
            ),
            "2020-05-02",
        )
        self.assertEqual(
            effective({"path": "", "stamp": "2020-05-01T23:17:00"}), "2020-05-01"
        )

    def test_chronology(self):
        days = pd.bdate_range("2010-01-01", "2023-09-15")
        first = record(1, "candidate", "2019-01-05")
        notice = record(2, "notice", "2019-01-07")
        later = record(3, "notice", "2019-01-21")
        a = chronological([later, notice, first], days)
        self.assertEqual(a.id.tolist(), ["2", "3"])
        self.assertEqual(a.priorId.tolist(), ["", "1"])
        self.assertEqual(a.priorDays.tolist(), [-1, 14])
        self.assertEqual(a.candidateDays.tolist(), [-1, 16])
        self.assertEqual(a.iloc[0].id, chronological([first, notice], days).iloc[0].id)

    def test_batch(self):
        a = [
            record(i, "other", "2019-05-21", True, "60000" + str(i)) for i in [1, 2, 3]
        ]
        a.append(record(5, "other", "2019-05-21", False, "600001"))
        z = chronological(a, pd.bdate_range("2019-05-01", "2019-05-31"))
        self.assertEqual(z.gridCount.tolist(), [3] * 3)
        self.assertTrue(z.grid.all())

    def test_bounds(self):
        x = pd.DataFrame(
            {
                "kind": ["notice"] * 2 + ["candidate"] * 2,
                "grid": True,
                "ratio": [10, 9, np.nan, 11],
                "candidateDays": [60, 61, -1, -1],
                "priorDays": [60, 61, 365, 366],
                "gridCount": 3,
            }
        )
        f = pd.DataFrame(flags(x))
        self.assertEqual(f.NP.tolist(), [True, False, False, False])
        self.assertEqual(f.PR.tolist(), [False, False, True, False])
        self.assertEqual(f.GH.tolist(), [True, False, False, True])
        self.assertEqual(f.GL.tolist(), [False, True, False, False])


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
        self.assertTrue((self.e.N == (self.e.NP | self.e.N0)).all())
        self.assertTrue((self.e.P == (self.e.PN | self.e.PR)).all())
        self.assertTrue((self.e.ratio.notna() == (self.e.GL | self.e.GH)).all())
        self.assertTrue((self.e.GC == (self.e.grid & self.e.gridCount.ge(3))).all())
        self.assertEqual(self.r["hash"], digest())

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
                (log.sell > "2010-01-01").all() and (log.sell < "2023-11-01").all()
            )

    def test_ratio_audit(self):
        d = json.loads((HERE / "audit.json").read_text())["grid"]
        self.assertEqual(d["n"], d["same"] + d["moved"] + d["missing"])
        self.assertEqual(len(d["repeated"]), 6)
        self.assertEqual(sum(x["value"] < 10 for x in d["repeated"]), 5)
        self.assertEqual(d["moved"], len(d["movedIds"]))

    def test_sampling(self):
        proof = json.loads((HERE / "proof.json").read_text())
        for k in ["P", "N", "GH", "GL", "NP"]:
            n = 10 if k == "NP" else 15
            ids = sorted(
                self.e[self.e[k]].id, key=lambda i: sha256(i.encode()).digest()
            )[:n]
            self.assertEqual(set(ids), {r["id"] for r in proof if k in r["rules"]})
        self.assertEqual(
            {r["priorId"] for r in proof if "NP" in r["rules"]},
            {r["id"] for r in proof if "prior" in r["rules"]},
        )

    def test_pairs(self):
        a = json.loads((HERE / "audit.json").read_text())["pairs"]
        z = self.e.dropna(subset=["style", "industry", "tape"])
        for k, r in a.items():
            i, j = k.split("-")
            diff = (
                z[z[i]].groupby("day").net.mean() - z[z[j]].groupby("day").net.mean()
            ).dropna()
            self.assertEqual(len(diff), r["days"])
            if len(diff):
                self.assertAlmostEqual(diff.mean(), r["diff"])

    def test_project_pairs(self):
        data = pd.read_csv(HERE / "projects.csv", dtype=str)
        proofs = json.loads((HERE / "proof.json").read_text())
        self.assertEqual(
            {r["id"]: r["priorId"] for r in proofs if "NP" in r["rules"]},
            dict(zip(data.notice, data.candidate, strict=True)),
        )
        self.assertEqual((data.stage1 == data.stage2).sum(), 6)
        for r in data.itertuples():
            for key, phrase in [(r.candidate, r.stage1), (r.notice, r.stage2)]:
                f = Path("/tmp/bw305/pdf") / (key + ".txt")
                if f.is_file():
                    self.assertIn(phrase, f.read_text())

    def test_attribution(self):
        a = pd.read_csv(HERE / "attribution.csv", dtype={"code": str})
        r = json.loads((HERE / "attribution.json").read_text())
        o = pd.read_csv(HERE / "orders.csv.gz", dtype={"code": str})
        for k, z in a.groupby("rule"):
            self.assertAlmostEqual(
                z.groupby("day").kept.mean().mean(), r[k]["daily"]["kept"]
            )
            self.assertAlmostEqual(
                z.pnl.sum(), self.r["tests"][k]["account"]["net_profit"], 5
            )
            for q in z[z.why == "held"].itertuples():
                self.assertTrue(
                    (
                        (o.rule == k)
                        & (o.code == q.code)
                        & (o.buy < q.buy)
                        & (o.sell >= q.buy)
                    ).any()
                )
        self.assertLess(r["GC"]["daily"]["kept"], 0)
        self.assertGreater(r["GC"]["daily"]["net"], 0)

    def test_execution(self):
        audit = json.loads((HERE / "audit.json").read_text())
        self.assertEqual(audit["timeline"]["checked"], len(self.e))
        self.assertLess(audit["execution"]["maxError"], 1e-6)
        self.assertTrue((self.e[self.e.status.eq(1)].net == 0).all())


if __name__ == "__main__":
    unittest.main()
