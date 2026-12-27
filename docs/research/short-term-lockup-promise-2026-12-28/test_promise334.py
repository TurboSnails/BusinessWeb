import json
import unittest

import numpy as np
import pandas as pd
from source334 import HERE, events, tag
from study334 import TESTS, base, digest, lib


def read(key):
    return pd.read_csv(
        HERE / (key + ".csv.gz"),
        dtype={"id": str, "peer": str, "code": str, "nextId": str},
    )


def test_title():
    assert tag("600001", "关于控股股东承诺不减持的公告") == "PC"
    assert tag("300001", "高管不减持承诺的公告") == "PN"
    assert tag("000001", "实控人自愿延长股份限售期的公告") == "LC"
    assert tag("688001", "股东追加股份锁定的公告") == "LN"
    for title in [
        "股东承诺不减持期限届满的公告",
        "股东自愿锁定股份解除限售的公告",
        "控股股东承诺不减持并自愿锁定的公告",
        "董事自愿延长授权的公告",
        "控股股东向特定对象发行承诺不减持公告",
    ]:
        assert tag("600001", title) not in ("PC", "PN", "LC", "LN")
    assert tag("920001", "股东追加股份锁定的公告") == "market"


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
                and all(d[d.index >= "2017"][ref].mean() > 0 for ref in base.REFS)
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
        self.assertEqual(len(stats["counts"]), 5)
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
        self.assertEqual(len(check), 40)

    def test_decomposition(self):
        decomposition = json.loads((HERE / "explain.json").read_text())
        details = json.loads((HERE / "filings.json").read_text())
        self.assertEqual(set(self.e.id), {r["id"] for r in details})
        for k in "PL":
            g = self.e[self.e[k]].dropna(subset=base.REFS)
            self.assertAlmostEqual(
                decomposition[k]["daily"], g.groupby("day").net.mean().mean()
            )
            self.assertAlmostEqual(
                decomposition[k]["july"]["without"]["trade"],
                g[~g.day.str.startswith("2015-07")].net.mean(),
            )
            self.assertTrue((self.e[k + "C"] == self.e.kind.eq(k + "C")).all())

    def test_paired(self):
        b = json.loads((HERE / "bridge.json").read_text())
        for k in "PL":
            x = self.e[self.e[k]].dropna(subset=base.REFS)
            a = x[x.V].groupby("day").net.mean()
            c = x[~x.V].groupby("day").net.mean()
            want = (a - c).dropna()
            self.assertEqual(list(want.index), [r["day"] for r in b[k]["common"]])
            np.testing.assert_allclose(want, [r["diff"] for r in b[k]["common"]])
