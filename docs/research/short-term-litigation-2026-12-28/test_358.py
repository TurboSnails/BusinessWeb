import hashlib
import json
import unittest

import pandas as pd
from render358 import render
from source358 import HERE, KINDS, events, source, tag


class Litigation(unittest.TestCase):
    def test_context(self):
        for title in [
            "关于控股股东股份质押和解除质押的公告",
            "关于拟签署和解协议的公告",
            "关于尚未达成和解的公告",
            "关于申请撤诉的公告",
            "收到判决书的更正公告",
        ]:
            self.assertEqual(tag("000001", title), "exclude")
        self.assertEqual(tag("800000", "公司撤诉公告"), "market")

    def test_titles(self):
        for title, k in [
            ("收到《民事调解书》", "A"),
            ("签署诉讼和解协议暨撤诉", "A"),
            ("法院批准撤诉", "B"),
            ("收到判决书", "C"),
            ("民事二审判决", "D"),
            ("终审判决", "D"),
            ("判决及撤诉", "conflict"),
        ]:
            self.assertEqual(tag("688001", title + "公告"), k)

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
            (stats["unique"], len(raw), len(stats["counts"])), (3043, 2016, 40)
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
            )[:12]
        ]
        self.assertEqual([r["id"] for r in docs], chosen)
        self.assertTrue(all(r["term"] and r["codeFound"] for r in docs))

    def test_results(self):
        e = pd.read_csv(HERE / "events.csv.gz", dtype={"code": str})
        self.assertTrue((e.buy > e.day).all() and (e.day >= e.date).all())
        self.assertFalse(e.duplicated(["code", "day"]).any())
        self.assertFalse(e.mixed.any())
        results = json.loads((HERE / "results.json").read_text())
        self.assertLess(results["last"], "2023-11-01")
        orders = pd.read_csv(HERE / "orders.csv.gz")
        self.assertEqual(len(results["tests"]), 8)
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
            if '"L358-litigation"' in line
        ]
        self.assertEqual(len(rows), 8)
        res = json.loads((HERE / "results.json").read_text())
        self.assertEqual({row["source_hash"] for row in rows}, {res["hash"]})
        self.assertEqual({row["params"]["rule"] for row in rows}, set(res["tests"]))

    def test_render(self):
        for name, text in zip(["RESULTS.md", "viewer.html"], render()):
            self.assertEqual((HERE / name).read_text(), text)
            self.assertNotIn("__ROWS__", text)


if __name__ == "__main__":
    unittest.main()
