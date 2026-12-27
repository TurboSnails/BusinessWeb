import json
import unittest
from types import SimpleNamespace

import numpy as np
import pandas as pd
from audit320 import p2
from source320 import HERE, events, tag
from study320 import TESTS, assign, base, digest, lib


def read(key):
    return pd.read_csv(
        HERE / (key + ".csv.gz"),
        dtype={"id": str, "peer": str, "code": str, "nextId": str},
    )


class Rules(unittest.TestCase):
    def test_titles(self):
        for title, result in [
            ("关于向激励对象授予限制性股票的公告", "R"),
            ("关于向激励对象首次授予股票期权的公告", "O"),
            ("关于限制性股票预留部分授予公告", "P"),
            ("关于向部分激励对象授予预留股票期权的公告", "P"),
            ("关于授予限制性股票与股票期权的公告", "mixed"),
            ("关于完成限制性股票首次授予登记的公告", "exclude"),
            ("关于调整授予限制性股票价格的公告", "exclude"),
            ("关于向激励对象授予限制性股票的法律意见书", "exclude"),
            ("关于回购注销已授予限制性股票的公告", "exclude"),
            ("关于终止授予股票期权的公告", "exclude"),
            ("关于限制性股票计划的公告", "other"),
        ]:
            self.assertEqual(tag("600000", title), result, title)
        self.assertEqual(tag("900000", "关于向激励对象授予限制性股票的公告"), "market")

    def test_dip(self):
        prices = np.full((30, 3), 10.0)
        prices[23] = [9, 9.01, 8.3]
        prices[24] = [11, 7, 9]
        v = np.ones_like(prices)
        v[3, 2] = np.nan
        group = pd.DataFrame(
            {
                "kind": list("ROP"),
                "t": [24] * 3,
                "j": range(3),
                "V": [False, True, True],
            }
        )
        y = assign(group, SimpleNamespace(c=prices), v)
        self.assertTrue(y.RD[0])
        self.assertFalse(y.OD[1])
        self.assertTrue(y.OV[1])
        self.assertFalse(y.PD[2])
        self.assertTrue(np.isnan(y.prior20[2]))

    def test_negative(self):
        for s in (
            "关于不实施2017年激励计划预留限制性股票授予的公告",
            "关于对授予的限制性股票进行处置的公告",
        ):
            self.assertIn(tag("600000", s, initial=True), ("R", "P"))
            self.assertEqual(tag("600000", s), "exclude")

    def test_dates(self):
        z = pd.DataFrame(
            {
                "id": list("abcdef"),
                "kind": list("RROPOR"),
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
        only = z.iloc[:2].copy()
        only["kind"] = "mixed"
        self.assertTrue(events(only, cal).mixed.all())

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
        self.assertTrue((a[["R", "O", "P"]].sum(axis=1) == 1).all())
        for k in "ROP":
            self.assertTrue((a[k + "V"] == (a[k] & a.V)).all())
            self.assertTrue((a[k + "D"] == (a[k] & a.prior20.le(-0.1 + 1e-12))).all())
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
        self.assertEqual(len(stats["counts"]), 28)
        self.assertTrue(all(a == b for a, b in stats["counts"].values()))
        self.assertTrue((self.e.day <= "2023-07-31").all())
        self.assertTrue((self.e.buy < "2023-11-01").all())
        self.assertFalse(self.e.mixed.any())

    def test_audit(self):
        audit = json.loads((HERE / "audit.json").read_text())
        self.assertEqual(audit["events"], len(self.e))
        self.assertEqual(audit["P2"], self.e.V.sum())
        docs = json.loads((HERE / "docs.json").read_text())
        for k in "ROP":
            self.assertEqual(len([r for r in docs if r["kind"] == k]), 15)


if __name__ == "__main__":
    unittest.main()
