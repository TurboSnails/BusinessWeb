import json
import unittest

import numpy as np
import pandas as pd

from audit310 import p2
from source310 import HERE, events, tag
from study310 import TESTS, base, digest, follow


def read(key):
    return pd.read_csv(
        HERE / (key + ".csv.gz"),
        dtype={"id": str, "peer": str, "code": str, "nextId": str},
    )


class Rules(unittest.TestCase):
    def test_titles(self):
        for title, result in [
            ("股东补充质押", "B"),
            ("董事解除质押并再次质押", "R"),
            ("控股股东解除质押及重新质押", "R"),
            ("控股股东股份质押补充公告", "exclude"),
            ("控股股东质押解除", "words"),
            ("关于股东解除后再质押及补充质押", "mixed"),
            ("股东发行可交换债券并补充质押", "exclude"),
        ]:
            self.assertEqual(tag("600000", title), result)
        self.assertEqual(tag("900000", "股东补充质押"), "market")

    def test_timing(self):
        z = pd.DataFrame(
            {
                "code": ["000001"] * 5,
                "id": list("abcde"),
                "date": [
                    "2010-12-31",
                    "2011-01-01",
                    "2011-01-02",
                    "2011-01-04",
                    "2011-03-07",
                ],
                "kind": list("BRBRB"),
            }
        )
        a = events(z, pd.bdate_range("2010-12-31", "2011-03-08"))
        self.assertEqual(list(a.id), list("cde"))
        self.assertEqual(list(a["repeat"]), [True, True, False])
        self.assertEqual(a.day.iloc[0], pd.Timestamp("2011-01-03"))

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
        self.assertTrue((a.B ^ a.R).all())
        for k in ["B", "R"]:
            self.assertTrue((a[k + "V"] == (a[k] & a.V)).all())
            self.assertTrue((a[k + "R"] == (a[k] & a.gapDays.between(1, 60))).all())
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
            self.assertAlmostEqual(
                r["checks"]["ex2018"], d[~d.index.str.startswith("2018")].net.mean()
            )

    def test_cash(self):
        orders = read("orders")
        for k in TESTS:
            z = orders[orders.rule == k]
            a = self.result["tests"][k]["account"]
            self.assertTrue((z.raw_open <= z.budgeted_limit).all())
            self.assertEqual(len(z) + a["end_positions"], a["counts"]["buys"])
            if not a["end_positions"]:
                self.assertAlmostEqual(z.pnl.sum() + 1e6, a["nav"], places=5)

    def test_follow_up(self):
        y = read("follow")
        x = self.e.copy()
        x["day"] = pd.to_datetime(x.day)
        self.assertTrue(
            (pd.to_datetime(y.date) - pd.to_datetime(y.day))
            .dt.days.dropna()
            .between(1, 60)
            .all()
        )
        self.assertEqual(list(y.id), list(follow(x).id))
        self.assertTrue((y.day >= "2017-05-27").all())
        self.assertTrue((y.day <= "2023-06-12").all())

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

    def test_strict_pairs(self):
        p = read("pairCheck")
        c = json.loads((HERE / "comparison.json").read_text())
        for k in ("BD", "RD"):
            u = p[(p.kind == k[0]) & (p.peer20 <= -0.1)]
            self.assertEqual(len(u), c[k]["both"])
            z = (
                (u.net - u.peerNet)
                .groupby([u.day, u.id])
                .mean()
                .groupby(level=0)
                .mean()
            )
            self.assertEqual(len(z), c[k]["full"]["days"])
            self.assertAlmostEqual(z.mean(), c[k]["full"]["diff"])

    def test_documents(self):
        from hashlib import sha256

        docs = json.loads((HERE / "docs.json").read_text())
        for k in "BR":
            want = sorted(
                self.e[self.e[k]].id, key=lambda i: sha256(i.encode()).hexdigest()
            )[:15]
            self.assertEqual([d["id"] for d in docs if d["kind"] == k], want)
        self.assertTrue(all(d["codeFound"] and len(d["sha256"]) == 64 for d in docs))


if __name__ == "__main__":
    unittest.main()
