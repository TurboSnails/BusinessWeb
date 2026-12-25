"""Unit tests and an independent array check for the frozen sample."""
import json
import unittest

import numpy as np
from statsmodels.regression.linear_model import OLS
from statsmodels.stats.multitest import multipletests

import run


class Mechanics(unittest.TestCase):
    def test_sign_and_zero(self):
        self.assertEqual(run.signals(100, 100, 100), (0, 0, ["all", "nonpos", "both_nonpos"]))
        self.assertEqual(run.signals(100, 99, 100)[2], ["all", "up"])
        self.assertEqual(run.signals(100, 101, 101)[2], ["all", "nonpos"])
        self.assertIn("both_up", run.signals(99, 100, 101)[2])

    def test_no_future_in_signal_and_full_hold(self):
        days = [f"2025-01-{i:02}" for i in range(1, 14)]
        prices = [100, 300, 400, 200, 100, 110, 111, 75, 74, 73, 72, 71, 120]
        def windows(p, lag):
            return run.windows(days, p, 6, set(days), lag)[0]
        rows = windows(prices, 1)
        self.assertEqual(len(rows), 1)
        self.assertEqual(windows(prices, 2), [])
        e = rows[0]
        self.assertAlmostEqual(e["prior5"], .10)
        self.assertAlmostEqual(e["day"], 111/110-1)
        self.assertAlmostEqual(e["gross"], 120/75-1)
        changed = windows(prices[:7] + [900]*6, 1)[0]
        self.assertEqual(changed["rules"], e["rules"])
        self.assertNotEqual(changed["gross"], e["gross"])

    def test_conflicts_and_fees(self):
        events = [dict(t=str(i), buy=i, sell=i+5, gross=.10, rules=rules)
                  for i, rules in [(1, ["all"]), (2, ["all", "up"]), (8, ["all"])]]
        trades, skipped = run.execute(events, "all", .001)
        self.assertEqual(skipped, ["2"])
        self.assertEqual(len(trades), 2)
        self.assertAlmostEqual(trades[0]["net"], 1.1*.999/1.001-1)
        self.assertEqual(run.execute(events, "up", .001)[0][0]["t"], "2")

    def test_intratrade_drawdown_and_idle_cash(self):
        a = run.account([dict(buy=1, sell=6)], [1, 100, 120, 90, 95, 110, 115, 80],
                        .0005, "2000-01-01", "2004-01-01")
        self.assertAlmostEqual(a["nav"], 115*.9995/(100*1.0005))
        self.assertAlmostEqual(a["max_drawdown"], -.25)
        self.assertAlmostEqual(a["cagr"], a["nav"]**.25-1)

    def test_holm_monotonic_and_capped(self):
        raw = dict(a=.02, b=.01, c=.9, d=.021, e=.7)
        expected = dict(a=.08, b=.05, c=1, d=.08, e=1)
        self.assertEqual(run.holm(raw), expected)

    def test_gate_boundaries(self):
        base = {"full": dict(n=50, diff=1, diff_others=1), "before": dict(diff=1),
                "since": dict(diff=1)}
        runs = dict(base=base, fee10=base, delay=base)
        test = dict(t=3, holm=.05)
        self.assertTrue(all(run.gates(runs, test).values()))
        base["full"]["n"] = 49
        base["since"]["diff"] = 0
        failed = {k for k, v in run.gates(runs, test).items() if not v}
        self.assertEqual(failed, {"n", "since"})


class FrozenSample(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.out = run.study()

    def test_dates(self):
        events = self.out["events"]
        self.assertEqual(len(events), 257)
        self.assertNotIn("2003-09-15", events)
        self.assertIn("2003-09-16", events)
        self.assertEqual(min(events), "1994-09-27")
        self.assertEqual(max(events), "2026-10-28")
        self.assertNotIn("2020-03-18", events)
        self.assertEqual(self.out["audit"]["frozen_in_window"], 258)

    def test_vectorized_comparison(self):
        data = json.loads(run.SPX.read_text())["daily"]["spx"]
        dates = np.array([d for d, _ in data])
        p = np.array([v for _, v in data])
        fd = set(json.loads(run.CALENDAR.read_text())["dates"]) - {"2003-09-15"}
        meeting = np.isin(dates, list(fd))
        up = p > np.roll(p, 1)
        prior = np.roll(p, 1) > np.roll(p, 6)
        masks = dict(all=np.ones(len(p), bool), up=up, nonpos=~up,
                     both_up=up & prior, both_nonpos=~up & ~prior)
        year = dates.astype("datetime64[Y]")
        for scenario, lag, fee in [("base", 1, .0005), ("fee10", 1, .001), ("delay", 2, .0005)]:
            complete = (dates >= "1994-09-01") & (np.arange(len(p)) < len(p)-lag-5)
            gross = np.roll(p, -lag-5) / np.roll(p, -lag) - 1
            for r, mask in masks.items():
                with self.subTest(rule=r, scenario=scenario):
                    actual = self.out["results"][r][scenario]
                    idx = np.flatnonzero(complete & meeting & mask)
                    self.assertTrue(np.all(np.diff(idx) > 5))
                    self.assertEqual(dates[idx].tolist(), list(actual["differences"]))
                    net = p[idx+lag+5]*(1-fee)/(p[idx+lag]*(1+fee))-1
                    ctrl = complete & ~meeting
                    diffs = net - [gross[ctrl & mask & (year == y)].mean() for y in year[idx]]
                    np.testing.assert_allclose(diffs, list(actual["differences"].values()), atol=1e-14)
                    for part in ("full", "since", "before"):
                        report = actual[part]
                        period = (dates >= report["start"]) & (dates <= report["end"])
                        ix = period[idx]
                        self.assertEqual(report["n"], ix.sum())
                        self.assertAlmostEqual(report["net"], net[ix].mean())
                        self.assertAlmostEqual(report["win"], (net[ix] > 0).mean())
                        self.assertAlmostEqual(report["diff"], diffs[ix].mean())
                        self.assertAlmostEqual(report["others"], gross[ctrl & period].mean())
                        factors = np.ones(len(p))
                        buys = idx[ix]+lag
                        factors[buys] /= 1+fee
                        for k in range(1, 6):
                            factors[buys+k] *= p[buys+k] / p[buys+k-1]
                        factors[buys+5] *= 1-fee
                        equity = factors.cumprod()
                        self.assertAlmostEqual(report["nav"], equity[-1])
                        self.assertAlmostEqual(report["max_drawdown"],
                                               (equity/np.maximum.accumulate(equity)-1).min())
                    if scenario == "base":
                        fit = OLS(diffs, np.ones(len(idx))).fit(
                            cov_type="cluster", cov_kwds={"groups": year[idx].astype(int)}, use_t=True)
                        test = self.out["tests"][r]
                        self.assertAlmostEqual(test["se"], fit.bse[0])
                        self.assertAlmostEqual(test["t"], fit.tvalues[0])
                        tail = fit.pvalues[0]/2
                        self.assertAlmostEqual(test["p"], tail if fit.tvalues[0] >= 0 else 1-tail)
        tests = list(self.out["tests"].values())
        adj = multipletests([t["p"] for t in tests], method="holm")[1]
        np.testing.assert_allclose(adj, [t["holm"] for t in tests])


if __name__ == "__main__":
    unittest.main()
