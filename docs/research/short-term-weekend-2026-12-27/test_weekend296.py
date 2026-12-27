"""Rebuild the pairs from exchange dates, bars and independently replay both accounts."""

import json
import unittest
from datetime import timedelta
from decimal import ROUND_HALF_UP, Decimal

import numpy as np
import pandas as pd

import weekend296 as w

# isort: split
from clock265 import REPO, load


def income(amount, r):
    k = int(amount // 1000.01)
    return (
        float(
            (Decimal(str(r)) * k * 10 / 365).quantize(
                Decimal(".01"), rounding=ROUND_HALF_UP
            )
        )
        - k / 100
    )


class TestWeekend(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.d = pd.read_csv(w.HERE / "tape.csv.gz")
        cls.log = pd.read_csv(w.HERE / "trades.csv.gz")
        cls.res = json.loads((w.HERE / "results.json").read_text())
        cls.annual = {
            x[0][:10]: x[1]
            for x in load(w.R / "bars.json.gz")["H60"]["rows"]
            if "14:00" in x[0]
        }

    def test_calendar(self):
        dates = pd.DatetimeIndex(
            [r[0] for r in load(REPO / "rates.json.gz")["em_H1"]["rows"]]
        ).sort_values()
        f = [
            str(t.date())
            for t in dates
            if t.weekday() == 4
            and "2022-11-17" <= str(t.date()) <= "2026-11-23"
            and all(t + timedelta(days=i) in dates for i in [-3, -2, -1, 3, 4])
        ]
        self.assertEqual(f, list(self.d.friday.unique()))
        self.assertEqual(len(f), 172)
        self.assertTrue(self.d.valid.all())
        self.assertEqual(self.d.late.sum(), 420)

    def test_tape(self):
        for a, x in w.data.read(w.data.TAPE).items():
            symbol = "G" if a == "518880" else "T"
            for late, tf in [(True, "30"), (False, "60")]:
                bars = {r[0]: r[1:] for r in x[tf]}
                for r in self.d[
                    (self.d.asset == symbol) & (self.d.late == late)
                ].itertuples():
                    self.assertEqual(
                        (r.rate, r.thursdayRate),
                        tuple(
                            round(float(self.annual[k]) * 1000)
                            for k in [
                                r.entry,
                                str(
                                    (pd.Timestamp(r.friday) - timedelta(days=1)).date()
                                ),
                            ]
                        ),
                    )
                    for day, price, qty in [
                        (r.entry, r.buy, r.entryVol),
                        (r.exit, r.sell, r.exitVol),
                    ]:
                        op, *_, vol = bars[day + " 11:30"]
                        self.assertEqual((price, qty), (op, vol))

    def test_differences(self):
        for k, log in self.log.groupby("rule"):
            z = self.d[(self.d.asset == k[0]) & ~self.d.late]

            def value(row, k=k):
                i = income(100001, self.annual[row.entry]) / 10
                end = row.sell / row.buy * 1e4
                dist = row["div"] / row.buy * 1e4
                if k.endswith("sell"):
                    return (10000 + i) * 0.9997 - end * 1.0003 - dist
                return end * 0.9997 + dist - 10003 - i

            a, b = [
                z[z.slot == tag].apply(value, axis=1).to_numpy()
                for tag in ["weekend", "mid"]
            ]
            np.testing.assert_allclose(log.A, a, atol=1e-9)
            np.testing.assert_allclose(log.B, a - b, atol=1e-9)
            for key, y in [("A", a), ("B", a - b)]:
                self.assertAlmostEqual(self.res["tests"][k][key]["mean"], np.mean(y))

    def test_replay(self):
        for k, log in self.log.groupby("rule"):
            sell = k.endswith("sell")
            free = ref = 20000 if sell else 100000
            z = self.d[
                (self.d.asset == k[0]) & ~self.d.late & (self.d.slot == "weekend")
            ]
            shares = initial = log.iloc[0].qty if sell else 0
            dividends = w.data.daily()[k[0]][1]
            paid = 0
            last = z.iloc[0].entry
            for r, s in zip(z.itertuples(), log.itertuples(), strict=True):
                rate = self.annual[r.entry]
                if sell:
                    div = sum(v for d, v in dividends.items() if last < d <= r.exit)
                    paid += div * shares
                    ref += div * initial
                    last = r.exit
                    if shares == initial:
                        rev = shares * r.buy * 0.9997
                        free += rev + income(rev, rate)
                        shares = min(initial, 100 * int(free // (r.sell * 100.03)))
                        free -= shares * r.sell * 1.0003
                    self.assertEqual(shares, s.remaining)
                else:
                    q = int(free // (r.mark * 105 * 1.0003)) * 100
                    self.assertEqual(q, s.qty)
                    free += q * (r.sell - r.buy + r.div) - 0.0003 * q * (r.sell + r.buy)
                    ref += income(ref, rate)
                self.assertAlmostEqual(s.nav, free + paid + shares * r.sell, 6)
                self.assertAlmostEqual(s.base, ref + initial * r.sell, 6)

    def test_stop(self):
        x = self.log[self.log.rule == "Gsell"]
        self.assertEqual(x.loc[x.remaining < 24000, "friday"].min(), "2025-09-05")
        self.assertTrue((x[x.friday > "2025-09-05"].qty == 0).all())
        self.assertTrue((self.log.free >= 0).all())

    def test_capacity(self):
        self.assertEqual(self.log.share.max(), 0.875)

    def test_repo(self):
        for cash in [999, 1000, 1000.02, 100000]:
            self.assertAlmostEqual(w.repo(cash, 1975), income(cash, "1.975"))

    def test_ledger(self):
        self.assertEqual(self.res["hash"], w.digest())
        self.assertTrue(
            all(x["holm"] == 1 and not x["watch"] for x in self.res["tests"].values())
        )


if __name__ == "__main__":
    unittest.main()
