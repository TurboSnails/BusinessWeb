import json
import unittest

import numpy as np
import pandas as pd
from source325 import HERE, events, prices, tag
from study325 import TESTS, base, classify, digest, lib


def read(key):
    return pd.read_csv(
        HERE / (key + ".csv.gz"),
        dtype={"id": str, "peer": str, "code": str, "nextId": str},
    )


class Rules(unittest.TestCase):
    def test_titles(self):
        self.assertEqual(tag("600000", "关于控股股东签订《股份转让协议》的公告"), "S")
        self.assertEqual(tag("000002", "控股股东协议转让股份完成过户登记的公告"), "C")
        for word in ["补充", "同一控制", "终止", "征集受让", "尚未完成过户", "解除"]:
            self.assertNotIn(
                tag("000002", "关于控股股东协议转让股份" + word + "的公告"), ["S", "C"]
            )

    def test_conflict(self):
        data = pd.DataFrame(
            {
                "date": ["2023-07-08", "2023-07-09", "2023-07-11"],
                "code": ["000001"] * 3,
                "label": ["S", "C", "S"],
                "id": ["a", "b", "c"],
            }
        )
        cal = pd.bdate_range("2023-07-07", "2023-07-14")
        z = events(data, cal)
        self.assertEqual(z.kind.tolist(), ["mixed", "S"])
        self.assertEqual(z.day.iloc[0], pd.Timestamp("2023-07-10"))
        self.assertTrue(z.equals(events(data.iloc[::-1], cal)))

    def test_quotes(self):
        for text, p in [
            ("12.35元/股", 12.35),
            ("每股转让价格为人民币4.932元", 4.932),
            ("以每股12元", 12),
        ]:
            self.assertEqual(prices("000001股份转让" + text, "000001"), [p])
        self.assertFalse(prices("000001股份转让价格不低于12元/股", "000001"))
        self.assertFalse(prices("000002股份转让12元/股", "000001"))
        self.assertEqual(prices("000001股份转让12元/股或13元/股", "000001"), [12, 13])

    def test_ties(self):
        self.assertEqual(
            [classify(y, 3) for y in [2.7, 2.70001, 3.29999, 3.3, np.nan]],
            ["L", "M", "M", "H", "N"],
        )


class Outputs(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.e = read("events")
        cls.result = json.loads((HERE / "results.json").read_text())

    def test_no_lookahead(self):
        a = self.e
        self.assertTrue(((a.day >= a.date) & (a.buy > a.day)).all())
        self.assertFalse(a.duplicated(["day", "code"]).any())
        self.assertTrue((a[["S", "C"]].sum(axis=1) == 1).all())
        for k in "SC":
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
        self.assertEqual(len(stats["counts"]), 9)
        self.assertTrue(all(a == b for a, b in stats["counts"].values()))
        self.assertTrue((self.e.day <= "2023-07-31").all())
        self.assertTrue((self.e.buy < "2023-11-01").all())
        self.assertFalse(self.e.mixed.any())

    def test_audit(self):
        audit = json.loads((HERE / "audit.json").read_text())
        self.assertEqual(audit["events"], len(self.e))
        self.assertEqual(audit["P2"], self.e.V.sum())
        docs = json.loads((HERE / "docs.json").read_text())
        self.assertEqual(
            {r["id"] for r in docs},
            set(self.e[self.e.S].id) | set(read_sample().query("group == 'C'").id),
        )
        self.assertEqual(len(set(self.e.id)), len(self.e))

    def test_sample(self):
        sample = read_sample()
        self.assertEqual(
            set(sample[sample.largest].id),
            set(self.e[self.e.H].nlargest(5, "premium").id),
        )
        self.assertTrue(sample[sample["sample"]].groupby("group").size().eq(15).all())


def read_sample():
    return pd.read_csv(HERE / "sample.csv", dtype={"id": str})


def test_manual():
    review = json.loads((HERE / "review.json").read_text())
    z = read("events")
    h = z[z.H]
    bad = [r["id"] for r in review["rows"] if r["review"] == "错读"]
    assert bad == ["1215496607"]
    assert set(h.id) <= {r["id"] for r in review["rows"]}
    clean = h[~h.id.isin(bad)]
    assert np.isclose(clean.groupby("day").net.mean().mean(), review["net"])
    assert (review["n"], review["days"], review["usable"], review["reached"]) == (
        42,
        41,
        39,
        1,
    )
    layout = json.loads((HERE / "layout.json").read_text())
    assert set(layout) == {"1205704685"} and layout["1205704685"]["pages"] == [5.6224]
    assert not set(h.id) & set(layout)
