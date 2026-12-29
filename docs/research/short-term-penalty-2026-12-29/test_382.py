import hashlib
import json
import unittest

import pandas as pd
from render382 import render
from source382 import HERE, KINDS, events, source, tag


class Penalty(unittest.TestCase):
    def test_context(self):
        for word in [
            "股东",
            "高管",
            "子公司",
            "未收到",
            "不予",
            "更正",
            "复议",
            "董事长",
        ]:
            self.assertEqual(tag("000001", word + "收到行政处罚决定书公告"), "exclude")
        self.assertEqual(tag("800000", "收到行政处罚决定书公告"), "market")

    def test_titles(self):
        for title, k in [
            ("收到《行政处罚决定书》", "A"),
            ("收悉行政处罚及市场禁入事先告知书", "B"),
            ("接到行政处罚事先听证告知书", "B"),
            ("收到行政处罚告知书", "other"),
            ("收到行政处罚事先告知书和行政处罚决定书", "conflict"),
        ]:
            self.assertEqual(tag("688001", title + "公告"), k)

    def test_history(self):
        rows = pd.DataFrame(
            [
                ("001", "2017-08-14", "B", "1"),
                ("001", "2018-08-14", "A", "2"),
                ("001", "2018-08-15", "A", "3"),
                ("002", "2017-08-14", "A", "4"),
                ("002", "2017-08-14", "B", "5"),
                ("002", "2017-08-15", "A", "6"),
                ("002", "2017-08-16", "B", "7"),
            ],
            columns=["code", "date", "kind", "id"],
        )
        z = events(rows, pd.bdate_range("2017-08-01", "2018-08-31"))
        self.assertEqual(list(z.loc[z.linked, "id"]), ["2"])

    def test_dates(self):
        rows = pd.DataFrame(
            [
                ("001", "2017-08-12", "A", "1"),
                ("001", "2017-08-13", "A", "2"),
                ("002", "2017-08-12", "B", "3"),
                ("002", "2017-08-14", "A", "4"),
            ],
            columns=["code", "date", "kind", "id"],
        )
        z = events(rows, pd.bdate_range("2017-08-01", "2017-08-15"))
        self.assertEqual(len(z), 2)
        self.assertEqual(list(z.mixed), [False, True])
        self.assertTrue(z.day.eq(pd.Timestamp("2017-08-14")).all())

    def test_input(self):
        raw, stats = source()
        self.assertEqual(
            (stats["unique"], len(raw), len(stats["counts"])), (1832, 914, 10)
        )
        self.assertTrue(raw.id.is_unique)
        self.assertTrue((raw.date >= raw.stamp.str[:10]).all())
        self.assertTrue((raw.date >= raw.path.str.split("/").str[1]).all())

    def test_samples(self):
        docs = json.loads((HERE / "docs.json").read_text())
        e = pd.read_csv(HERE / "events.csv.gz", dtype={"id": str})
        chosen = [
            i
            for k in KINDS
            for i in sorted(
                e[e.kind == k].id, key=lambda i: hashlib.sha256(i.encode()).hexdigest()
            )
        ]
        self.assertEqual([r["id"] for r in docs], chosen)
        self.assertTrue(all(r["term"] and len(r["sha256"]) == 64 for r in docs))
        self.assertEqual([r["id"] for r in docs if not r["codeFound"]], ["1204332025"])
        self.assertEqual(
            [sum(r["mentionsCSRC"] for r in docs if r["kind"] == k) for k in KINDS],
            [113, 99],
        )

    def test_results(self):
        e = pd.read_csv(HERE / "events.csv.gz", dtype={"code": str})
        self.assertTrue((e.buy > e.day).all() and (e.day >= e.date).all())
        self.assertFalse(e.duplicated(["code", "day"]).any())
        self.assertFalse(e.mixed.any())
        results = json.loads((HERE / "results.json").read_text())
        self.assertLess(results["last"], "2023-11-01")
        orders = pd.read_csv(HERE / "orders.csv.gz")
        self.assertEqual(len(results["tests"]), 4)
        for k, r in results["tests"].items():
            z = e[e.kind.eq(k[0]) & (e.V if len(k) > 1 else True)]
            daily = z.groupby("day").net.mean()
            self.assertEqual((len(z), len(daily)), (r["matched"], r["dates"]))
            self.assertAlmostEqual(daily.mean(), r["net"])
            self.assertAlmostEqual(
                daily.sort_values().iloc[:-5].mean(), r["checks"]["drop5"]
            )
            paid = orders.loc[orders.rule == k, "pnl"]
            self.assertAlmostEqual(paid.sum() - paid.max(), r["checks"]["exBest"])
            self.assertFalse(r["watch"])

    def test_ledger(self):
        ledger = HERE.parents[2] / "research-py/factor-ledger/cn.jsonl"
        rows = [
            json.loads(line)
            for line in ledger.read_text().splitlines()
            if '"L382-penalty"' in line
        ]
        self.assertEqual(len(rows), 4)
        res = json.loads((HERE / "results.json").read_text())
        self.assertEqual({row["source_hash"] for row in rows}, {res["hash"]})
        self.assertEqual({row["params"]["rule"] for row in rows}, set(res["tests"]))

    def test_render(self):
        for name, text in zip(["RESULTS.md", "viewer.html"], render()):
            self.assertEqual((HERE / name).read_text(), text)
            self.assertNotIn("__ROWS__", text)


if __name__ == "__main__":
    unittest.main()
