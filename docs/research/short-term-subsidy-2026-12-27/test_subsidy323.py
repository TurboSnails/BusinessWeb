import json
import unittest

import numpy as np
import pandas as pd
from audit323 import p2
from source323 import HERE, events, tag
from study323 import TESTS, base, digest, lib


def read(key):
    return pd.read_csv(
        HERE / (key + ".csv.gz"),
        dtype={"id": str, "peer": str, "code": str, "nextId": str},
    )


class Rules(unittest.TestCase):
    def test_titles(self):
        self.assertEqual(tag("600000", "关于全资子公司收到政府补助的公告"), "receipt")
        self.assertEqual(tag("300001", "关于获得多项政府补助的公告"), "award")
        self.assertEqual(tag("830000", "关于收到政府补助的公告"), "market")
        for term in (
            "未收到",
            "收到政府补助的更正",
            "申请",
            "收到政府补助进展",
            "退回",
            "预计获得",
            "收到政府补助的回复",
        ):
            self.assertEqual(tag("600000", term + "政府补助的公告"), "exclude")

    def test_history(self):
        dates = [
            "2010-01-04",
            "2011-01-04",
            "2012-01-05",
            "2012-01-07",
            "2012-01-08",
            "2012-01-11",
        ]
        df = pd.DataFrame(
            {
                "id": list("123456"),
                "date": dates,
                "code": "000001",
                "label": ["award", "receipt", "award", "receipt", "award", "award"],
            }
        )
        cal = pd.bdate_range("2010-01-01", "2012-01-12")
        r = events(df, cal)
        self.assertEqual(list(r.kind), ["B", "C", "mixed", "D"])
        self.assertEqual(r.iloc[-1].previous, pd.Timestamp("2012-01-09"))
        self.assertTrue(r.equals(events(df.sample(frac=1, random_state=1), cal)))
        self.assertEqual(events(df.iloc[:3], cal).kind.to_list(), ["B", "C"])

    def test_review(self):
        a = json.loads((HERE / "review.json").read_text())
        self.assertEqual(len(a), 60)
        self.assertEqual(sum(d["bodyReceipt"] == "yes" for d in a), 57)
        self.assertEqual(sum(d["intervalTotal"] for d in a), 39)
        self.assertEqual(len({d["id"] for d in a}), 60)

    def test_pattern(self):
        x = pd.DataFrame(
            {
                "volume": [10] + [13, 10] * 5,
                "open": [2] * 11,
                "close": [2] + [3, 1] * 5,
                "is_suspended": False,
            }
        )
        self.assertTrue(p2(x))
        x.loc[1, "volume"] = 12
        self.assertFalse(p2(x))
        x.loc[1, "volume"] = 14
        x.loc[0, "is_suspended"] = True
        self.assertFalse(p2(x))


class Outputs(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.e = read("events")
        cls.result = json.loads((HERE / "results.json").read_text())

    def test_no_lookahead(self):
        a = self.e
        self.assertTrue(((a.day >= a.date) & (a.buy > a.day)).all())
        self.assertFalse(a.duplicated(["day", "code"]).any())
        self.assertTrue((a[["A", "B", "C", "D"]].sum(axis=1) == 1).all())
        for k in "ABCD":
            self.assertTrue((a[k + "V"] == (a[k] & a.V)).all())
        self.assertTrue((a.loc[a.status == 1, "net"] == 0).all())

    def test_aggregate(self):
        self.assertEqual(self.result["hash"], digest())
        for k in TESTS:
            r = self.result["tests"][k]
            x = self.e[self.e[k]].dropna(subset=base.REFS)
            d = x.groupby("day")[["net", *base.REFS]].mean()
            self.assertEqual((len(x), len(d)), (r["matched"], r["dates"]))
            self.assertAlmostEqual(r["net"], d.net.mean())
            for f in base.REFS:
                self.assertAlmostEqual(r[f]["mean"], d[f].mean())
            p = lib.holm({j: v["p"] for j, v in self.result["tests"].items()})[k]
            self.assertAlmostEqual(p, r["holm"])
            expected = bool(
                r["screen"]
                and p <= 0.05
                and all(
                    r[z]["nav"] > 1e6 and not r[z]["end_positions"]
                    for z in ("account", "delay")
                )
            )
            self.assertEqual(r["watch"], expected)

    def test_cash(self):
        orders = read("orders")
        for k in TESTS:
            z = orders[orders.rule == k]
            a = self.result["tests"][k]["account"]
            self.assertTrue((z.raw_open <= z.budgeted_limit).all())
            self.assertEqual(len(z) + a["end_positions"], a["counts"]["buys"])
            if not a["end_positions"]:
                self.assertAlmostEqual(z.pnl.sum() + 1e6, a["nav"], places=5)

    def test_peers(self):
        events = read("selection")
        p = read("peers").merge(self.e[["day", "id"]], on="id", validate="many_to_one")
        self.assertTrue(
            p.merge(events, left_on=["day", "peer"], right_on=["day", "code"]).empty
        )
        np.testing.assert_allclose(
            self.e.peer_net, self.e.id.map(p.groupby("id").net.mean()), atol=1e-12
        )

    def test_coverage(self):
        stats = self.result["stats"]
        self.assertEqual(len(stats["counts"]), 14)
        self.assertTrue(all(a == b for a, b in stats["counts"].values()))
        self.assertTrue((self.e.day <= "2023-07-31").all())
        self.assertTrue((self.e.buy < "2023-11-01").all())
        self.assertFalse(self.e.mixed.any())

    def test_audit(self):
        audit = json.loads((HERE / "audit.json").read_text())
        self.assertEqual(audit["events"], len(self.e))
        self.assertEqual(audit["P2"], self.e.V.sum())
        docs = json.loads((HERE / "docs.json").read_text())
        for k in "ABCD":
            self.assertEqual(len([r for r in docs if r["kind"] == k]), 15)


if __name__ == "__main__":
    unittest.main()
