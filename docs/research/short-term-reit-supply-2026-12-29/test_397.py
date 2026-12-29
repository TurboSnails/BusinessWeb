"""Run using research-py Python. The source audit is separate from the return engine."""
import gzip
import json
from statistics import mean
import unittest

import study397 as s


class SupplyTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.panel, cls.events = s.load()
        cls.report, cls.details = s.study()
        cls.filled = [x for x in cls.details if "base" in x]

    def test_no_duplicate_dates_and_advance_notice(self):
        seen = set()
        for e in self.events:
            key = e["release"], e["code"]
            self.assertNotIn(key, seen)
            seen.add(key)
            self.assertLess(e["published"], e["release"])
        self.assertEqual(len(seen), 101)
        self.assertEqual(len(self.filled), 79)

    def test_distinguishes_separate_releases_and_excludes_off_market_units(self):
        a = [(x["release"], x["units"]) for x in self.events
             if x["code"]=="508000" and x["release"].startswith("2026-06")]
        self.assertEqual(a, [("2026-06-16", 69048914), ("2026-06-22", 50000000)])
        self.assertFalse(any(x["code"]=="180202" and x["release"].startswith("2024") for x in self.events))

    def test_liquidity_is_point_in_time(self):
        ds = list(range(23))
        tape = {d:[10,10,10,10,100,3000000] for d in ds}
        tape[21][4] = 10000
        tape[22] = None
        self.assertEqual(s.eligible(tape, ds, 21), (3000000, 100, 2000))
        tape[1][0] = 0
        self.assertIsNone(s.eligible(tape, ds, 21))
        self.assertFalse(s.excluded([("2026-03-03", 12)], 10,"2026-03-02"))
        self.assertTrue(s.excluded([("2026-03-03", 12)], 10,"2026-03-03"))

    def test_independent_price_and_cash(self):
        # Raw mills to yuan, cash in hundred-thousandths. Ignore entry-day distribution.
        ds = self.panel["days"]
        for row in self.filled:
            x, code = row["x"], row["code"]
            tape = self.panel["tape"][code]
            total = sum(tape[d][4] for d in ds[x-20:x])
            self.assertEqual(total <= row["units"], row["large"])
            self.assertEqual(ds[x+1], row["buy"])
            self.assertEqual(ds[x+6], row["due"])
            start, end = (tape[ds[x+k]][0]/1000 for k in (1,6))
            cash = sum(self.panel["divs"][code].get(d,0) for d in ds[x+2:x+7])/100000
            self.assertEqual(row["base"]["status"], "fill")
            answer = ((end*.999+cash)/(start*1.001)-1)*10000
            self.assertAlmostEqual(answer,row["base"]["net"], places=8)

    def test_missed_and_delayed(self):
        days = [dict(op=1000, v=500, ref=100000, div=0) for _ in range(10)]
        days[1]["op"] = 1051
        self.assertEqual(s.order(days,0,"base")["net"],0)
        days[1]["op"] = 1000
        days[1]["div"] = 3000
        days[6]["op"] = 900
        days[7]["div"] = 1000
        result = s.order(days,0,"base")
        self.assertEqual(result["exit"],7)
        self.assertAlmostEqual(result["gross"],100)

    def test_equal_dates_and_same_fund_control(self):
        for name, big in (("E1",False),("E2",True)):
            rows = [r for r in self.filled if r["large"] or not big]
            dates = sorted({r["release"] for r in rows})
            for row in rows:
                self.assertEqual(len(set(row["peers"])), 3)
                self.assertNotIn(row["code"],row["peers"])
                if row["earlier"] is not None:
                    self.assertEqual(self.panel["days"][row["x"]-20],row["earlier"])
            average = mean(mean(r["base"]["net"] for r in rows if r["release"] == d) for d in dates)
            self.assertAlmostEqual(average,self.report["results"][name]["tests"]["avg"][0])

    def test_reproducible_results(self):
        frozen = json.loads((s.HERE/"results.json").read_text())
        for key, value in self.report["results"].items():
            expected = frozen["results"][key]
            self.assertEqual(value["watch"],expected["watch"])
            for field in ("avg","t","p","days","ci"):
                s.np.testing.assert_allclose(value["tests"][field], expected["tests"][field], atol=1e-8)
            self.assertAlmostEqual(value["account"]["profit"], expected["account"]["profit"])
        saved = json.loads(gzip.decompress((s.HERE/"details.json.gz").read_bytes()))
        self.assertEqual(len(self.details),len(saved))


if __name__ == "__main__":
    unittest.main()
