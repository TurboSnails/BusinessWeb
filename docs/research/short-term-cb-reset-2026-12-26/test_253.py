import unittest
from bisect import bisect_right
from collections import defaultdict

from pdf253 import candidate
from run253 import FEE, IX, before, trade
from select253 import DS, HERE, f, group, load, pair, windows


class TestTerms(unittest.TestCase):
    def test_title(self):
        self.assertTrue(candidate("关于向下修正某转债转股价格的公告"))
        for s in ["提议", "建议", "不", "可能", "拟向下修正", "预计触发"]:
            self.assertFalse(candidate("关于" + s + "向下修正某转债转股价格的公告"))

    def test_labels(self):
        self.assertEqual(
            pair("修正前转股价格:12.29元修正后转股价格:9.59元")[:2], ("12.29", "9.59")
        )
        self.assertFalse(pair("修正前转股价格:15元修正后转股价格不低于10元")[0])
        self.assertFalse(pair("修正前转股价格:10元修正后转股价格:15元")[0])

    def test_threshold(self):
        self.assertEqual(group("11.55", "9.24"), "H")
        self.assertEqual(group("11.55", "9.25"), "S")
        self.assertEqual(group("10", "10"), "")

    def test_repeat(self):
        rows = [
            {
                "entry": DS[500 + i],
                "stamp": "x",
                "id": str(i),
                "kind": "H",
                "code": "a",
                "old": "10",
                "new": "7",
            }
            for i in [0, 20, 21, 50, 50]
        ]
        rows[-1]["new"] = "6"
        windows(rows)
        self.assertEqual(
            [r["status"] for r in rows],
            ["pending", "repeat", "pending", "conflict", "conflict"],
        )

    def test_before(self):
        q = {DS[501]: [100, 100], DS[502]: [103, 110], DS[503]: [109, 111]}
        self.assertAlmostEqual(before(q, DS[502], DS[503]), 0.09)
        self.assertIsNone(before(q, DS[501], DS[502]))

    def test_cap(self):
        i = IX["2024-01-03"]
        q = {DS[j]: [100, 100, 1] for j in range(i - 1, i + 7)}
        q[DS[i]][0] = 105.001
        self.assertEqual(trade(q, i, 5)["status"], "limit")
        q[DS[i]][0] = 105
        self.assertAlmostEqual(
            trade(q, i, 5)["net"], 100 / 105 * (1 - FEE) / (1 + FEE) - 1
        )


class TestReplay(unittest.TestCase):
    def test_universe(self):
        rows = load("selection.csv")
        seen = defaultdict(set)
        for r in rows:
            self.assertEqual(
                r["entry"],
                DS[bisect_right(DS, max(r["stamp"][:10], r["path"].split("/")[1]))],
            )
            if r["code"]:
                seen[r["entry"]].add(r["code"])
        for r in rows:
            if r["status"] != "ok":
                continue
            for c in "AB":
                controls = set(r[c].split())
                self.assertEqual(len(controls), 5)
                self.assertFalse(controls & seen[r["entry"]])
            self.assertTrue(all(k[:2] == r["code"][:2] for k in r["B"].split()))
            self.assertEqual(r["rules"], "F" + group(r["old"], r["new"]))

    def test_independent_means(self):
        from statistics import mean

        from events209 import read

        results = read(HERE / "results.json")
        orders = f.read(HERE / "orders.json.gz")
        for rule, result in results.items():
            daily = defaultdict(list)
            for o in orders:
                if o["rule"] != rule:
                    continue
                xs = o["primary"]
                t = xs[o["code"]]
                ret = (
                    (t["sell"] * 0.9985) / (t["buy"] * 1.0015) - 1
                    if "buy" in t
                    else 0.0
                )
                self.assertAlmostEqual(t["net"], ret)
                diffs = [
                    ret
                    - mean(
                        xs[k]["sell"] / xs[k]["buy"] - 1 if "buy" in xs[k] else 0
                        for k in o[g]
                    )
                    for g in "AB"
                ]
                daily[t["entry"]].append([ret, *diffs])
            self.assertEqual(len(daily), result["days"])
            for i, value in enumerate(
                [result["net"], result["A"]["diff"], result["B"]["diff"]]
            ):
                self.assertAlmostEqual(
                    mean(mean(x[i] for x in day) for day in daily.values()), value
                )

    def test_portfolio(self):
        books = f.read(HERE / "accounts.json.gz")
        for sets in books.values():
            for b in sets.values():
                self.assertAlmostEqual(
                    1e6 + sum(o["pnl"] for o in b["orders"]), b["daily"][-1][-1]
                )
                self.assertTrue(all(cash >= 0 for _, cash, _, _ in b["daily"]))
                self.assertTrue(all(o["qty"] % 10 == 0 for o in b["orders"]))
