import unittest
from collections import Counter
from statistics import mean

from parse306 import dates, windows
from run306 import HERE, RULES, cohort, low, pdf

# isort: split
from events209 import read


class TestSchedule(unittest.TestCase):
    def test_unknown(self):
        self.assertEqual(
            dates(
                "自2024年5月6日至本次权益分派股权登记日止暂停转股，登记日后第一个交易日恢复转股",
                "2024-05-01",
            ),
            {"IN": "2024-05-06", "OUT": ""},
        )

    def test_roles(self):
        self.assertEqual(
            dates(
                "转股起止时间:2023年5月4日至2028年10月26日暂停转股时间:2023年5月12日至2023年5月19日恢复转股时间:2023年5月22日",
                "2023-05-10",
            ),
            {"IN": "2023-05-12", "OUT": "2023-05-22"},
        )

    def test_premium(self):
        self.assertTrue(low(115.5, 105))
        self.assertFalse(low(115.501, 105))

    def test_chronology(self):
        rows = pdf.load("windows.csv")
        self.assertEqual(len({(z["stage"], z["code"], z["entry"]) for z in rows}), 1263)
        self.assertTrue(all(r["available"] < r["entry"] for r in rows))
        self.assertEqual(Counter(z["stage"] for z in rows), {"IN": 533, "OUT": 730})

    def test_revision(self):
        data = [
            dict(z, reason=int(z["reason"]))
            for z in pdf.load("classified.csv")
            if z["code"] == "123014" and z["day"] < "2019-07"
        ]
        for d, w in [("2019-06-27", "2019-07-04"), ("2019-06-28", "2019-07-05")]:
            self.assertEqual(
                [
                    z["entry"]
                    for z in windows([r for r in data if r["day"] <= d])
                    if z["stage"] == "OUT" and z["entry"] > "2019"
                ],
                [w],
            )

    def test_mixed(self):
        self.assertEqual(
            [
                (r["stage"], r["entry"])
                for r in pdf.load("windows.csv")
                if r["code"] == "127045" and r["entry"].startswith("2024-12")
            ],
            [("IN", "2024-12-20"), ("OUT", "2024-12-30")],
        )

    def test_rules(self):
        orders = read(HERE / "orders.json.gz")
        stats = read(HERE / "results.json")
        for k in RULES:
            rows = cohort(orders, k)
            self.assertEqual(len(rows), stats[k]["n"])
            self.assertAlmostEqual(mean(r["net"] for r in rows), stats[k]["net"])
            self.assertFalse(stats[k]["quantitative"])
        first = read(HERE / "initial.json")
        for k in ["INlow", "OUT", "OUTlow", "OUThigh"]:
            self.assertEqual(first[k], stats[k])

    def test_holm(self):
        best = 0
        for i, x in enumerate(
            sorted(read(HERE / "results.json").values(), key=lambda v: v["p"])
        ):
            best = max(best, min(1, (6 - i) * max(x["A"]["p"], x["B"]["p"])))
            self.assertEqual(best, x["holm"])

    def test_profit(self):
        for k, book in read(HERE / "accounts.json.gz").items():
            pnl = sorted(z["pnl"] - z["carry"] for z in book["orders"])
            test = read(HERE / "audit.json")["rules"][k]
            self.assertAlmostEqual(sum(pnl[:-5]), test["remaining"])
            self.assertAlmostEqual(
                sum(row["pnl"] for row in test["years"].values()), sum(pnl)
            )
