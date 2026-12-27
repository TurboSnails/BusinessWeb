import json
import unittest

import numpy as np
import pandas as pd

from audit317 import p2
from source317 import HERE, events, tag
from study317 import TESTS, base, digest


def read(key):
    return pd.read_csv(
        HERE / (key + ".csv.gz"),
        dtype={"id": str, "peer": str, "code": str, "nextId": str},
    )


class Rules(unittest.TestCase):
    def test_titles(self):
        for title, result in [
            ("收到《药品注册证书》", "R"),
            ("全资子公司获得药品注册批件", "R"),
            ("通过一致性评价的公告", "E"),
            ("获临床试验批准通知书", "C"),
            ("药品未通过一致性评价", "exclude"),
            ("收到药品注册证书及不予批准通知书", "exclude"),
            ("获得药品注册证书暨通过一致性评价", "mixed"),
            ("药品注册批件", "other"),
        ]:
            self.assertEqual(tag("600000", title), result)
        self.assertEqual(tag("900000", "获得药品注册批件"), "market")

    def test_dates(self):
        z = pd.DataFrame(
            {
                "id": list("abcdef"),
                "kind": list("RRECER"),
                "code": ["600000"] * 6,
                "date": [
                    "2010-12-31",
                    "2011-01-01",
                    "2011-01-02",
                    "2011-01-04",
                    "2012-01-04",
                    "2012-01-04",
                ],
            }
        )
        cal = pd.bdate_range("2010-12-31", "2012-01-05")
        a = events(z, cal)
        self.assertEqual(a.day.iloc[0], pd.Timestamp("2011-01-03"))
        self.assertEqual(a.mixed.tolist(), [True, False, True])
        t = events(z[z.kind.eq("R")], cal)
        self.assertEqual(t.fresh.tolist(), [False, True])
        self.assertEqual(events(z[z.kind.eq("E")], cal).fresh.tolist(), [True, True])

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
        self.assertTrue((a[["R", "E", "C"]].sum(axis=1) == 1).all())
        for k in "REC":
            self.assertTrue((a[k + "V"] == (a[k] & a.V)).all())
            self.assertTrue((a[k + "F"] == (a[k] & ~a.gapDays.between(1, 365))).all())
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
            self.assertFalse(r["watch"])
            self.assertEqual(r["holm"], 1)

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
        for f in ["twins", "peers"]:
            p = read(f).merge(
                self.e[["day", "id", "V"]], on="id", validate="many_to_one"
            )
            self.assertTrue(
                p.merge(events, left_on=["day", "peer"], right_on=["day", "code"]).empty
            )
            if f == "twins":
                self.assertTrue(p.V.all())
                self.assertTrue(p.groupby("id").peer.nunique().ge(5).all())
            else:
                controls = p.groupby("id").net.mean()
                np.testing.assert_allclose(
                    self.e.peer_net, self.e.id.map(controls), atol=1e-12
                )

    def test_tail(self):
        c = json.loads((HERE / "checks.json").read_text())
        orders = read("orders")
        for k, r in c.items():
            d = self.e[self.e[k]].groupby("day").net.mean().sort_values()
            self.assertAlmostEqual(d.iloc[:-5].mean(), r["drop5"]["net"])
            self.assertAlmostEqual(d.iloc[:-1].mean(), r["drop1"]["net"])
            y = orders[orders.rule == k]
            self.assertAlmostEqual(y.pnl.sum() - y.pnl.max(), r["exBest"])
            self.assertEqual(len(d), r["all"]["days"])

    def test_case(self):
        x = pd.read_csv(HERE / "case.csv").set_index("date")
        self.assertEqual(x.loc["2020-01-15", "open"], 7.43)
        self.assertEqual(x.index[3 + 10], "2020-02-06")
        self.assertEqual(x.loc["2020-02-06", "open"], 15.16)
        self.assertTrue((x.open.iloc[[2, 3]] < x.upper.iloc[[2, 3]]).all())

    def test_documents(self):
        from hashlib import sha256

        docs = json.loads((HERE / "docs.json").read_text())
        for k in "REC":
            want = sorted(
                self.e[self.e[k]].id, key=lambda i: sha256(i.encode()).hexdigest()
            )[:12]
            self.assertEqual(
                [d["id"] for d in docs if d["kind"] == k and d["sample"]], want
            )
        self.assertTrue(
            all(
                d["matched"] and d["codeFound"] and len(d["sha256"]) == 64 for d in docs
            )
        )


if __name__ == "__main__":
    unittest.main()
