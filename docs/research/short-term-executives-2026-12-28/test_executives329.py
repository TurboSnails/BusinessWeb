import json
import unittest

import numpy as np
import pandas as pd
from source329 import HERE, events, tag
from study329 import TESTS, base, digest, lib


def read(key):
    return pd.read_csv(
        HERE / (key + ".csv.gz"),
        dtype={"id": str, "peer": str, "code": str, "nextId": str},
    )


def test_title():
    assert tag("300123", "关于董事长辞职及选举新任董事长的公告") == "CY"
    assert tag("300123", "关于董事长辞职及副董事长代行职务的公告") == "CN"
    assert tag("300123", "关于副董事长辞职的公告") == "ambiguous"
    assert tag("300123", "关于财务总监兼董事会秘书辞职的公告") == "ambiguous"
    assert tag("300123", "关于财务总监辞职及聘任财务总监的公告") == "FY"
    assert tag("300123", "关于财务负责人辞职并聘任副总经理的公告") == "FN"
    assert tag("300123", "关于董事会秘书辞职及聘请董事会秘书的公告") == "SY"
    assert tag("300123", "关于董事会秘书辞职的更正公告") == "exclude"
    assert tag("300123", "关于董事会秘书辞职及董事长代行职责的公告") == "SN"


def test_overlap():
    rows = pd.DataFrame(
        [
            {"id": "1", "code": "000001", "date": "2020-05-10", "label": "CN"},
            {"id": "2", "code": "000001", "date": "2020-05-11", "label": "FY"},
        ]
    )
    z = events(rows, pd.bdate_range("2020-05-08", "2020-05-12"))
    assert len(z) == 1 and z.iloc[0].mixed and z.iloc[0].kind == "mixed"


class Outputs(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.e = read("events")
        cls.result = json.loads((HERE / "results.json").read_text())

    def test_no_lookahead(self):
        a = self.e
        self.assertTrue(((a.day >= a.date) & (a.buy > a.day)).all())
        self.assertFalse(a.duplicated(["day", "code"]).any())
        self.assertTrue((a[["F", "S", "C"]].sum(axis=1) == 1).all())
        for k in "FSC":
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
        self.assertEqual(len(stats["counts"]), 4)
        self.assertTrue(all(len(y) == 9 for y in stats["counts"].values()))
        self.assertTrue(
            all(a == b for y in stats["counts"].values() for a, b in y.values())
        )
        self.assertTrue((self.e.day <= "2023-07-31").all())
        self.assertTrue((self.e.buy < "2023-11-01").all())
        self.assertFalse(self.e.mixed.any())

    def test_audit(self):
        audit = json.loads((HERE / "audit.json").read_text())
        self.assertEqual(audit["events"], len(self.e))
        self.assertEqual(audit["P2"], self.e.V.sum())
        docs = json.loads((HERE / "docs.json").read_text())
        check = json.loads((HERE / "review.json").read_text())
        self.assertEqual({r["id"] for r in docs}, {r["id"] for r in check})
        self.assertTrue(all(len(r["sha256"]) == 64 for r in docs))
        import hashlib

        z = self.e.assign(
            h=self.e.id.map(lambda v: hashlib.sha256(str(v).encode()).hexdigest())
        )
        self.assertEqual(
            set(z.sort_values("h").groupby("kind").head(10).id.astype(str)),
            {r["id"] for r in check},
        )
        self.assertEqual(len(check), 60)

    def test_minute_replay(self):
        from concentration329 import run

        q = run()
        self.assertEqual(q, json.loads((HERE / "concentration.json").read_text()))
        self.assertTrue(
            all(
                r["open"] == r["dailyOpen"]
                and r["volumeDiff"] == 0
                and r["closeOK"]
                and r["highOK"]
                and r["lowOK"]
                for bars in q["tape"].values()
                for r in bars
            )
        )
        self.assertEqual([len(v) for v in q["tape"].values()], [11, 14])
        self.assertLess(q["rules"]["FV"]["noTwo"]["net"], 0)

    def test_roles(self):
        for role in "FCS":
            self.assertTrue(
                (self.e[role] == (self.e[role + "Y"] | self.e[role + "N"])).all()
            )
            self.assertFalse((self.e[role + "Y"] & self.e[role + "N"]).any())
