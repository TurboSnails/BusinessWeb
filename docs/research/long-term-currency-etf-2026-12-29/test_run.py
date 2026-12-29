"""Run synthetic tests offline and verify the frozen archive with L399_VERIFY=1."""
import csv
import json
import math
import os
import unittest
from pathlib import Path

import run


class Rules(unittest.TestCase):
    def test_pool_and_signal_dates(self):
        first = dict.fromkeys(run.SYMBOLS, "1996-03-18")
        first["ENOR"] = "2012-01-24"
        idx = {m: [100]*14 for m in ("2010-10", "2011-10", "2011-04", "2012-04")}
        idx["2011-10"][8] = idx["2012-04"][8] = 10
        end, b, w = run.targets("2011-12", first, idx)
        self.assertEqual(end, "2011-10")
        self.assertEqual((b[8], w[8]), (0, 0))
        self.assertEqual(w[:5], (0.2,)*5)
        end, b, w = run.targets("2012-06", first, idx)
        self.assertEqual(end, "2012-04")
        self.assertEqual((b[8], w[8]), (1/14, 0.2))

    def test_unavailable_sell_and_deadline(self):
        self.assertEqual(run.execute((1, 0), (0, 1), (0, 500), 9), ((1, 0), 0, "waiting"))
        self.assertEqual(run.execute((1, 0), (0, 1), (500, 0), 10), ((1, 0), 0, "expired"))
        self.assertEqual(run.execute((1, 0), (0, 1), (1, 1), 10), ((0, 1), 2, "filled"))

    def test_execution_lag(self):
        days = ["1996-06-28", "1996-07-01", "1996-07-31"]
        funds = {t: dict(zip(days, [(10, 10, 1), (12, 10, 1), (12, 10, 1)]))
                 for t in run.SYMBOLS}
        idx = {m: [100]*14 for m in ("1995-04", "1996-04")}
        panel = funds, idx, days, dict.fromkeys(run.SYMBOLS, "1996-03-18")
        _, rows, _ = run.simulate(panel)
        self.assertAlmostEqual(rows[0]["E1"], 1.2 * 0.999)
        self.assertAlmostEqual(rows[0]["E2"], 0.999)
        self.assertAlmostEqual(run.simulate(panel, price=1)[1][0]["E1"], 0.999)

    def test_drift_and_peak(self):
        g, w = run.drift((0.5, 0.5), (2.0, 1.0))
        self.assertEqual(g, 1.5)
        self.assertEqual(w, (2/3, 1/3))
        self.assertAlmostEqual(run.drawdown([0.8, 1.5, 1.05], 1), 0.3)

    def test_matching(self):
        d = json.loads((run.HERE / "summary.json").read_text())
        for case in ("main", "stress", "price_only"):
            for period in d[case].values():
                for k, b in (("E1", "B"), ("E2", "B2")):
                    self.assertEqual(period[k]["matched_base"], b)
                    self.assertAlmostEqual(period[k]["matched_delta"],
                                           period[k]["cagr"] - period[b]["cagr"])
                    self.assertGreaterEqual(period[k]["daily_mdd"], period[k]["mdd"])


@unittest.skipUnless(os.getenv("L399_VERIFY"), "set L399_VERIFY=1 for frozen archive replay")
class Replay(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        folder = os.getenv("L399_DIR")
        cls.data = run.load_data(Path(folder) if folder else None)
        cls.daily, cls.monthly, cls.trades = run.simulate(cls.data)

    def test_frozen_results(self):
        self.assertEqual(len(self.monthly), 282)
        self.assertEqual(len(self.trades), 188)
        with (run.HERE / "orders.csv").open() as f:
            saved = list(csv.DictReader(f))
        self.assertEqual(saved, [{k: str(v) for k, v in row.items()} for row in self.trades])
        results = json.loads((run.HERE / "summary.json").read_text())
        for key, args in (("main", {}), ("stress", {"fee": 0.003}), ("price_only", {"price": 1})):
            stats = run.summary(*run.simulate(self.data, **args)[:2])
            for period, metrics in stats.items():
                for k, values in metrics.items():
                    for name in ("cagr", "mdd", "daily_mdd", "matched_delta"):
                        self.assertAlmostEqual(values[name], results[key][period][k][name], places=11)

    def test_share_accounting(self):
        # Independent units-of-adjusted-shares check for every close, including zero-volume delays.
        quotes = self.data[0]
        for key in run.KEYS:
            fills = {t["last_attempt"]: t["tickers"].split() for t in self.trades
                     if t["key"] == key and t["status"] == "filled"}
            units, cash = {}, 1.0
            for row in self.daily:
                d = row["day"]
                values = {t: qty*quotes[t][d][0] for t, qty in units.items()}
                wealth = sum(values.values()) + cash
                if d in fills:
                    names = fills[d]
                    diff = sum(abs(values.get(t, 0) - (wealth/len(names) if t in names else 0))
                               for t in set(names).union(units))
                    wealth -= 0.001*diff
                    cash = 0.0
                    units = {t: wealth / len(names) / quotes[t][d][0] for t in names}
                self.assertAlmostEqual(row[key], wealth, places=10)


if __name__ == "__main__":
    unittest.main()
