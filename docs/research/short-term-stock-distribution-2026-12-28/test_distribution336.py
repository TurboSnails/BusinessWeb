import json
import unittest

import numpy as np
import pandas as pd
from classify336 import classify
from source336 import HERE, events, tag
from study336 import TESTS, base, digest, lib


def read(key):
    return pd.read_csv(
        HERE / (key + ".csv.gz"),
        dtype={"id": str, "peer": str, "code": str, "nextId": str},
    )


def test_title():
    assert tag("600001", "关于利润分配预案预披露的公告") == "preview"
    assert tag("300001", "关于控股股东提议分红的公告") == "preview"
    for t in ["利润分配预披露的补充公告", "转增预披露问询公告", "利润分配预案公告"]:
        assert tag("600001", t) != "preview"
    assert tag("920001", "利润分配预披露公告") == "market"


def test_units():
    assert (
        classify("每10股派发现金股利3元,送红股3股,每10股转增7股。每10股转增7股")[
            "label"
        ]
        == "PC"
    )
    assert classify("每十股转增9.5股,共计转增2000000股")["label"] == "PN"
    assert (
        classify("每10股派人民币现金2元,不送红股,不以公积金转增股本。")["label"] == "LN"
    )
    for t in [
        "每十股01010分配总额",
        "每10股转增不超过10股",
        "每10股转增5股。每10股转增6股",
        "每10股派1元,另有转增方案",
        "合计转增10股",
    ]:
        assert classify(t)["label"] in ("unclear", "conflict")


def test_overlap():
    rows = pd.DataFrame(
        [
            {"id": "1", "code": "000001", "date": "2020-05-10", "label": "PC"},
            {"id": "2", "code": "000001", "date": "2020-05-11", "label": "LN"},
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
        self.assertTrue((a[["P", "L"]].sum(axis=1) == 1).all())
        for k in "PL":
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
                and all(d[d.index >= "2018-11-23"][ref].mean() > 0 for ref in base.REFS)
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
        self.assertEqual(len(stats["counts"]), 6)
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
        labels = json.loads((HERE / "labels.json").read_text())
        self.assertEqual({r["id"] for r in docs}, set(labels))
        for r in check:
            q = labels[r["id"]]
            self.assertEqual(sum(q["gift"] + q["transfer"]), r["shares"])
            self.assertEqual(q["label"], r["kind"])
        self.assertTrue(all(len(r["sha256"]) == 64 for r in docs))
        import hashlib

        z = self.e.assign(
            h=self.e.id.map(lambda v: hashlib.sha256(str(v).encode()).hexdigest())
        )
        self.assertEqual(
            set(z.sort_values("h").groupby("kind").head(10).id.astype(str)),
            {r["id"] for r in check},
        )
        self.assertEqual(len(check), 30)

    def test_decomposition(self):
        bridge = json.loads((HERE / "bridge.json").read_text())
        for k in TESTS:
            x = self.e[self.e[k]]
            self.assertAlmostEqual(bridge[k]["all"], x.net.mean())
            self.assertAlmostEqual(
                bridge[k]["daily"],
                x.dropna(subset=base.REFS).groupby("day").net.mean().mean(),
            )
            self.assertAlmostEqual(
                sum(w["pnl"] for w in bridge[k]["windows"].values()), bridge[k]["end"]
            )
        self.assertTrue((self.e.PC == (self.e.shares >= 10)).all())
        self.assertTrue(
            (self.e.PN == ((self.e.shares > 0) & (self.e.shares < 10))).all()
        )

    def test_paired(self):
        b = json.loads((HERE / "bridge.json").read_text())
        for k in "PL":
            x = self.e[self.e[k]].dropna(subset=base.REFS)
            a = x[x.V].groupby("day").net.mean()
            c = x[~x.V].groupby("day").net.mean()
            want = (a - c).dropna()
            self.assertEqual(list(want.index), [r["day"] for r in b[k]["common"]])
            np.testing.assert_allclose(want, [r["diff"] for r in b[k]["common"]])
