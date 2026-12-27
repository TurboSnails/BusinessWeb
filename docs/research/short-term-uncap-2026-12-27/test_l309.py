import json
import unittest

import numpy as np
import pandas as pd

from sources309 import combine
from study309 import HERE, TESTS, base, digest, nearest


def read(name):
    return pd.read_csv(HERE / (name + ".csv.gz"), dtype={"code": str, "peer": str})


class Replay(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.e = read("events")
        cls.r = json.loads((HERE / "results.json").read_text())

    def test_sources(self):
        rows = combine()
        self.assertEqual(rows, json.loads((HERE / "roster.json").read_text()))
        self.assertEqual(sum("恢复上市" not in x["kind"] for x in rows), 613)
        for x in rows:
            if "id" in x:
                self.assertTrue(x["d"] < x["day"] and "申请" not in x["title"])

    def test_ties_and_exclusions(self):
        refs = dict(nearest(np.zeros((9, 6)), np.arange(9) // 7, np.arange(9) >= 2, 0))
        for r in base.REFS:
            np.testing.assert_equal(refs[r], np.arange(2, 7))
        self.assertNotIn(
            "industry",
            dict(nearest(np.zeros((9, 6)), np.arange(9) // 6, np.arange(9) >= 2, 0)),
        )

    def test_dates(self):
        e = self.e
        self.assertTrue(
            (
                (e.prior < e.day)
                & (e.day < e.buy)
                & (e.X ^ e.S)
                & (e.U ^ e.D)
                & (e.U == (e.ret > 1e-10))
            ).all()
        )
        np.testing.assert_allclose(1 + e.ret, (1 + e.gap) * (1 + e.intraday))
        self.assertTrue((e.loc[e.status == 1, "net"] == 0).all())

    def test_peers(self):
        p = read("peers")
        all_events = read("selection")
        self.assertTrue(
            p.merge(all_events, left_on=["day", "peer"], right_on=["day", "code"]).empty
        )
        self.assertTrue(p.groupby(["day", "code", "ref"]).peer.nunique().eq(5).all())
        means = p.groupby(["day", "code", "ref"]).gross.mean().unstack()
        e = self.e.set_index(["day", "code"])
        for f in base.REFS:
            np.testing.assert_allclose(
                e.net - means[f].reindex(e.index), e[f], atol=1e-12
            )

    def test_daily(self):
        self.assertEqual(digest(), self.r["hash"])
        for k in TESTS:
            r = self.r["tests"][k]
            x = self.e[self.e[k]].dropna(subset=base.REFS)
            d = x.groupby("day").net.mean()
            self.assertEqual((len(x), len(d)), (r["matched"], r["dates"]))
            self.assertAlmostEqual(r["net"], d.mean())
            self.assertFalse(r["watch"])

    def test_cash(self):
        orders = read("orders")
        for k in TESTS:
            a = self.r["tests"][k]["account"]
            z = orders[orders.rule == k]
            self.assertEqual(len(z), a["counts"]["buys"])
            self.assertAlmostEqual(z.pnl.sum() + 1e6, a["nav"], places=5)
            self.assertTrue((z.raw_open <= z.budgeted_limit).all())


if __name__ == "__main__":
    unittest.main()
