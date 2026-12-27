import json
import unittest

import numpy as np
import pandas as pd
from source332 import HERE, events, tag
from study332 import TESTS, base, digest, lib


def read(key):
    return pd.read_csv(
        HERE / (key + ".csv.gz"),
        dtype={"id": str, "peer": str, "code": str, "nextId": str},
    )


def test_title():
    assert tag("300123", "关于终止公司2018年度非公开发行A股股票事项的公告") == "TN"
    assert tag("600001", "关于终止向特定对象发行股票事项并撤回申请文件的公告") == "TW"
    assert tag("002003", "非公开发行股票获得中国证监会核准批复的公告") == "AC"
    assert (
        tag("688001", "向特定对象发行股票申请获得中国证监会同意注册批复的公告") == "AR"
    )
    for name in [
        "关于终止非公开发行股票募集资金投资项目的公告",
        "关于终止向不特定对象发行可转换公司债券公告",
        "关于公司非公开发行股票未获得证监会核准的公告",
        "关于终止筹划非公开发行股份的公告",
        "董事会决议公告",
    ]:
        assert tag("002003", name) not in ("TW", "TN", "AC", "AR")


def test_overlap():
    rows = pd.DataFrame(
        [
            {"id": "1", "code": "000001", "date": "2020-05-10", "label": "TW"},
            {"id": "2", "code": "000001", "date": "2020-05-11", "label": "AR"},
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
        self.assertTrue((a[["T", "A"]].sum(axis=1) == 1).all())
        for k in "TA":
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

    def test_groups(self):
        assert (self.e["T"] ^ self.e.A).all()
        for k, left, right in [("T", "TW", "TN"), ("A", "AC", "AR")]:
            assert (self.e[k] == (self.e[left] | self.e[right])).all()
            assert not (self.e[left] & self.e[right]).any()
            assert (self.e[k + "V"] == (self.e[k] & self.e.V)).all()


def test_title_correction():
    assert tag("600000", "关于终止非公开发行A股股票事项的公告") == "TN"
    assert tag("600000", "关于终止向特定对象发行人民币A股股票并撤回申请的公告") == "TW"
    assert tag("000001", "关于非公开发行A股股票获得中国证监会核准批复的公告") == "AC"
    assert (
        tag("300000", "关于向特定对象发行A股股票获得中国证监会同意注册批复的公告")
        == "AR"
    )
    assert tag("600000", "关于终止非公开发行A股票事项的公告") == "TN"


def test_execution_chain():
    fills = read("fills")
    events_table = read("events")
    bridge = json.loads((HERE / "bridge.json").read_text())
    for k, r in bridge.items():
        x = fills[fills.rule == k]
        assert len(x) == events_table[k].sum()
        assert not x.duplicated(["buy", "code"]).any()
        assert abs(r["daily"] - x.groupby("buy").net.mean().mean()) < 1e-9
        assert abs(r["all"] - x.net.mean()) < 1e-9
        for label, v in r["skips"].items():
            assert v["n"] == (x.reason == label).sum()
            x = x[x.reason != label]
            assert abs(x.net.mean() - v["remainingNet"]) < 1e-9
        assert abs((x.net * x.paid).sum() / x.paid.sum() - r["estimate"]) < 1e-9
        assert abs(x.pnl.sum() / x.paid.sum() - r["realized"]) < 1e-9
        assert abs(x.pnl.sum() - r["end"]) < 1e-6


def test_termination_docs():
    docs = pd.DataFrame(json.loads((HERE / "termination-docs.json").read_text()))
    events = read("events")
    assert set(docs.id) == set(events[events["T"]].id)
    assert docs.codeFound.all() and docs.meeting.sum() == 22
    assert docs[docs.kind == "TN"].withdraw.sum() == 34
    assert docs[docs.kind == "TW"].withdraw.all()
    assert docs.evidence.sum() == 335
    by_day = (
        events[events["T"] & ~events.title.str.contains("说明会|交流会|新增关联交易")]
        .groupby("day")
        .net.mean()
    )
    assert len(by_day) == 284 and round(by_day.mean() * 100, 3) == -1.272
