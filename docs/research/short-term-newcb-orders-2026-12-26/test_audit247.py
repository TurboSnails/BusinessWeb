import math
import unittest
from statistics import mean

import pandas as pd

from audit247 import DS, HERE, MODES, buy, check, m, simulate


class Audit(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.df = pd.read_csv(HERE / "legs.csv", dtype={"new": str, "code": str})
        cls.res = m.read(HERE / "results.json")

    def test_queue(self):
        self.assertEqual(buy("open", 105000, 105000, 100000, "bars"), 105000)
        self.assertEqual(buy("rest", 105001, 105000, 100000, {"low": 105000}), 0)
        self.assertEqual(buy("rest", 105001, 105000, 100000, {"low": 104999}), 105000)
        self.assertEqual(buy("open", 120000, 120000, 100000, {}), 0)
        self.assertIsNone(buy("hour", 99000, 105000, 100000, "volume"))
        self.assertEqual(buy("hour", 110000, 105000, 100000, {"hour": 103000}), 103000)

    def test_quotes(self):
        x = [[d, 100, 102, 99, 101, 10] for d in ("10:30", "11:30", "14:00", "15:00")]
        self.assertEqual(
            check(x, "11", (100, 101, 400)), {"hour": 100000, "low": 99000}
        )
        self.assertEqual(check(x + x[:1], "11", (100, 101, 500)), "bars")
        self.assertEqual(check(x, "12", (100, 101, 400)), "volume")
        self.assertEqual(check(x, "12", (100.002, 101, 40)), "open")

    def test_delayed_exit(self):
        q = {d: (100, 100, 500) for d in DS[:21]}
        del q[DS[10]]

        def play(get):
            return simulate(
                "hour", {"entry": DS[0]}, {"cap": 105000, "ref": 100000}, q, get
            )

        result = play(lambda d: {"hour": 80000 if d == DS[11] else 101000})
        self.assertEqual(result["end"], DS[12])
        self.assertEqual(len(result["marks"]), 12)
        self.assertEqual(play(lambda d: {"hour": 80000})["sell"], 0)
        self.assertIsNone(play(lambda d: "bars" if d == DS[11] else {"hour": 101000}))

    def test_pairs(self):
        self.assertEqual(len(self.df), 123 * 6)
        for k, b in self.df.groupby("new"):
            self.assertEqual(b.code.nunique(), 6)
            self.assertTrue(all(c.startswith(k[:2]) for c in b.code))
            self.assertEqual(list(b.leg), list(range(6)))
        self.assertEqual(len(self.df[self.df.opening == self.df.cap]), 0)
        self.assertEqual(sum(self.df.hour_status == "missing"), 14)

    def test_crosscheck(self):
        refs = m.read(HERE / "tencent.json")
        z = self.df[self.df.open_status == "skip"]
        self.assertEqual(len(z), 7)
        for x in z.itertuples():
            q = refs[x.code + "_" + x.entry]["quotes"][0]
            self.assertEqual((float(q[1]), float(q[4])), (x.opening, x.low))
            self.assertLess(x.low, x.cap)
            self.assertEqual(x.rest_buy, x.cap)

    def test_profit(self):
        for fee in [15, 30]:
            f = fee / 10000
            for mode in MODES:
                for key in ["all", "clean"]:
                    profit = []
                    for rec in self.df[self.df.leg == 0].to_dict("records"):
                        if key == "clean" and rec["hour_status"] == "missing":
                            continue
                        j = mode if rec[mode + "_status"] != "missing" else "open"
                        if rec[j + "_status"] == "filled":
                            qty = 10 * math.floor(10000 / rec["cap"] / (1 + f))
                            profit.append(
                                qty
                                * (
                                    rec[j + "_sell"] * (1 - f)
                                    - rec[j + "_buy"] * (1 + f)
                                )
                            )
                    s = self.res["accounts"][str(fee)][key + "_" + mode]
                    self.assertEqual(s["trades"], len(profit))
                    self.assertAlmostEqual(s["profit"], sum(profit), places=6)
                    self.assertEqual(s["skips"], 0)

    def test_daily_spreads(self):
        for mode in MODES:
            z = self.df[
                ~self.df.new.isin(self.df.loc[self.df.hour_status == "missing", "new"])
            ].copy()
            gross = (z[mode + "_sell"] / z[mode + "_buy"] - 1).fillna(0)
            new = (z[mode + "_sell"] / z[mode + "_buy"] * 0.9985 / 1.0015 - 1).fillna(0)
            z["part"] = new.where(z.leg == 0, -gross / 5)
            days = z.groupby(["date", "new"]).part.sum().groupby(level=0).mean()
            res = self.res["pairs"]["strict_" + mode]
            self.assertEqual(len(days), res["days"])
            self.assertAlmostEqual(mean(days), res["delta"])
            self.assertAlmostEqual(mean(sorted(days)[:-5]), res["trim"])

    def test_nav(self):
        v = pd.read_csv(HERE / "nav.csv")
        for (name, fee, mode), g in v.groupby(["sample", "bps", "mode"]):
            s = self.res["accounts"][str(fee)][name + "_" + mode]
            self.assertEqual(list(g.date), DS)
            self.assertGreaterEqual(g.cash.min(), 0)
            self.assertAlmostEqual(
                (g.equity / g.equity.cummax() - 1).min(), s["drawdown"]
            )
            self.assertAlmostEqual(g.cash.iloc[-1] - 1e6, s["profit"])


if __name__ == "__main__":
    unittest.main()
