import gzip
import json
import unittest
from hashlib import sha256
from types import SimpleNamespace

import numpy as np
import pandas as pd

from resume303 import digest, flags, industry, locate
from titles303 import HERE, classify


class Logic(unittest.TestCase):
    def test_words(self):
        self.assertEqual(classify("600001", "终止重大资产重组暨复 牌公告"), "stop")
        self.assertEqual(classify("300001", "股票复牌公告"), "other")
        for s in ("申请延期复牌", "暂不复牌", "复产公告", "复牌核查意见"):
            self.assertEqual(classify("000001", s), "exclude")
        self.assertEqual(classify("510300", "基金复牌"), "market")

    def test_boundary(self):
        for i in [0, 1, 2, 10, 11]:
            a = np.ones(30, dtype=bool)
            a[18 - i : 18] = False
            self.assertEqual(locate(a, 18), (17 - i, 18) if 1 <= i <= 10 else None)

    def test_window(self):
        a = np.ones(30, dtype=bool)
        a[15:18] = False
        self.assertIsNone(locate(a, 15))
        self.assertEqual(locate(a, 16), (14, 18))
        a[19] = False
        self.assertIsNone(locate(a, 16))

    def test_sector(self):
        a = np.ones((4, 7))
        m = SimpleNamespace(
            pool=a.astype(bool), ind=a.copy(), c=a.copy(), close_ff=a.copy()
        )
        m.ind[0, -1] = 2
        m.close_ff[1] = [100, 1, 1, 1.03, 1.05, 1.1, 100]
        n, g = industry(m, 0, 2, 0)
        self.assertEqual(n, 5)
        self.assertAlmostEqual(g, 0.03)
        m.pool[0, 2] = False
        self.assertTrue(np.isnan(industry(m, 0, 2, 0)[1]))

    def test_ties(self):
        d = pd.DataFrame(
            flags(
                pd.Series(["stop"] * 4),
                np.zeros(4),
                np.array([0, np.nan, 0.1, 0.1]),
                np.array([-0.1, 0, 0.1, 0.08]),
            )
        )
        self.assertEqual(d.DRAG.tolist(), [False, False, False, True])
        self.assertEqual(d.LEAD.tolist(), [False, False, True, False])
        self.assertFalse(d.UP.any())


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
        self.assertTrue((self.e.UP ^ self.e.DOWN).all())
        self.assertTrue((self.e.LAG == (self.e.CATCH | self.e.DRAG)).all())
        self.assertTrue(((self.e.LAG | self.e.LEAD) == self.e.sector.gt(0)).all())
        self.assertTrue(self.e.halt.between(1, 10).all())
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

    def test_sampling(self):
        proof = json.loads((HERE / "proof.json").read_text())
        self.assertEqual(len(proof), 29)
        self.assertTrue(all(r["near"] and r["codeHit"] for r in proof))
        for k in ["LAG", "LEAD", "STOP"]:
            ids = sorted(
                self.e[self.e[k]].id, key=lambda i: sha256(i.encode()).digest()
            )[:10]
            self.assertEqual(set(ids), {r["id"] for r in proof if k in r["rules"]})

    def test_regimes(self):
        data = json.loads((HERE / "audit.json").read_text())["slices"]
        z = self.e.dropna(subset=["style", "industry", "tape"])
        for k, record in data.items():
            for label, mask in [
                ("excluding2015", ~z.day.str.startswith("2015")),
                ("since2019", z.day.ge("2019")),
                ("blocked", z.blocked),
                ("clear", ~z.blocked),
            ]:
                use = z[z[k] & mask]
                self.assertEqual(len(use), record[label]["events"])
                self.assertAlmostEqual(
                    use.groupby("day").net.mean().mean(), record[label]["net"]
                )

    def test_execution(self):
        audit = json.loads((HERE / "audit.json").read_text())
        self.assertEqual(audit["timeline"]["checked"], len(self.e))
        self.assertLess(audit["execution"]["maxError"], 1e-6)
        self.assertTrue((self.e[self.e.status.eq(1)].net == 0).all())


if __name__ == "__main__":
    unittest.main()
