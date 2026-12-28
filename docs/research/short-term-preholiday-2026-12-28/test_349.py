import json
import unittest
from datetime import date

import audit349 as audit
import numpy as np
import pandas as pd
from study349 import HERE, SYMS, book, lib, panels


class Checks(unittest.TestCase):
    def test_holidays(self):
        self.assertNotIn(date(2021, 12, 31), audit.regular(2022))
        self.assertIn(date(2022, 6, 20), audit.regular(2022))
        self.assertNotIn(date(2021, 6, 18), audit.regular(2021))
        self.assertIn(date(2025, 4, 18), audit.regular(2025))

    def test_independent_days(self):
        days, _ = lib.load()
        rows = audit.calendar([t.date() for t in days])
        self.assertEqual(len(rows), 223)
        self.assertEqual(sum(r["early"] == "True" for r in rows), 27)
        self.assertNotIn("2025-01-09", {r["holiday"] for r in rows})
        self.assertEqual(
            next(r["reopen"] for r in rows if r["holiday"] == "2007-01-01"),
            "2007-01-03",
        )

    def bars(self):
        q = pd.DataFrame(
            {"cl": 100.0, "op": 99.0, "volume": 123.0, "unit": 1.0, "div": 0.0},
            index=pd.bdate_range("2021-02-01", periods=95),
        )
        q.loc[q.index[23], "div"] = 2.0
        return q

    def test_dividend_timing(self):
        p = panels(self.bars())
        self.assertAlmostEqual(p.gross.iloc[23], 0.02)
        self.assertAlmostEqual(p.day.iloc[23], 100 / 99 - 1)
        self.assertAlmostEqual(p.gap.iloc[23], 0.01)
        self.assertAlmostEqual(p.gross.iloc[24], 0)

    def test_no_reuse(self):
        q = self.bars()
        a, h = book(q, q.index[[23, 25, 28]])
        self.assertEqual(a.qty.iloc[0], 951)
        self.assertLess(a.qty.iloc[1], 50)
        self.assertGreater(a.qty.iloc[2], 900)
        self.assertAlmostEqual(h.due.iloc[-1], a.proceeds.iloc[-1] + 1902)

    def test_limit(self):
        q = self.bars()
        q.loc[q.index[22], "cl"] = 106.0
        a, h = book(q, [q.index[23]])
        self.assertEqual(a.qty.iloc[0], 0)
        self.assertTrue(h.wealth.eq(100000).all())

    def test_split(self):
        q = self.bars()
        q.loc[q.index[:23], "unit"] = 2.0
        a, h = book(q, [q.index[23]])
        self.assertEqual(a.qty.iloc[0] * 2, a.sold.iloc[0])
        self.assertAlmostEqual(
            h.wealth.iloc[1],
            100000 - a.cost.iloc[0] + a.proceeds.iloc[0] + a.coupon.iloc[0],
        )

    def test_results(self):
        r = json.loads((HERE / "results.json").read_text())["tests"]
        a = json.loads((HERE / "audit.json").read_text())
        z = pd.read_csv(HERE / "trades.csv.gz")
        self.assertEqual(list(r), SYMS)
        self.assertEqual(len(z), 892)
        for k in SYMS:
            d = z[z.fund == k]
            p = r[k]["parts"]
            self.assertAlmostEqual(a[k]["diff"], p["all"]["diff"])
            self.assertAlmostEqual(d.net.mean(), p["all"]["net"])
            self.assertTrue((d.qty > 0).all())
            self.assertAlmostEqual(d.wealth.iloc[-1], r[k]["account"]["end"])
            self.assertAlmostEqual(np.prod(1 + d.net), d.nav.iloc[-1])
            self.assertGreaterEqual(r[k]["holm"], r[k]["p"])
            self.assertFalse(r[k]["watch"])

    def test_cost_explorer(self):
        html = (HERE / "viewer.html").read_text()
        data = json.loads(html.split("const data=")[1].split(", $=")[0])
        a = json.loads((HERE / "audit.json").read_text())
        for k in SYMS:
            for group, m in data[k]["parts"].items():
                for fee, key in [(0.0005, "diff"), (0.001, "stress")]:
                    net = (m["gross"] - fee * (1 + m["tradedRatio"])) / (1 + fee)
                    self.assertAlmostEqual(net - m["ref"], m[key])
                if group == "all":
                    f = a[k]["feeBreakEven"] * 0.0001
                    self.assertAlmostEqual(
                        (m["gross"] - f * (1 + m["tradedRatio"])) / (1 + f), m["ref"]
                    )


if __name__ == "__main__":
    unittest.main()
