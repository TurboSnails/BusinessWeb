import math
import unittest

import numpy as np

import l165 as hk


class FrozenTest(unittest.TestCase):
    def test_flow_and_gaps(self):
        def row(day, buy, sell, net):
            return dict(TRADE_DATE=day, MUTUAL_TYPE="002", BUY_AMT=buy, SELL_AMT=sell, NET_DEAL_AMT=net)
        rows = [row("2020-01-01", 4, 6, -2), row("2020-01-02", None, None, 0), row("2020-01-03", 0, 0, 0)]
        self.assertEqual(hk.channel(rows, "002"), ({"2020-01-01": -.2}, ["2020-01-02", "2020-01-03"]))
        with self.assertRaises(ValueError):
            hk.channel(rows + rows, "002")
        with self.assertRaises(ValueError):
            hk.channel([row("2020-01-04", 5, 1, 2)], "002")

    def test_joint_prior_only_strict(self):
        sh = {i: i / 200 for i in range(121)}
        sz = dict(sh)
        sh[121] = 1  # no Shenzhen row, cannot affect history
        sh[122], sz[122] = 1, -1
        _, out = hk.rank(sh, sz)
        self.assertEqual(list(out), [120, 122])
        np.testing.assert_allclose(out[120][2], [95.2/200]*2)
        np.testing.assert_allclose(out[122][1], [24.8/200]*2)
        self.assertEqual(out[122][3], (False, False, True, False, True, False))
        flat = dict.fromkeys(range(121), .1)
        self.assertFalse(any(hk.rank(flat, flat)[1][120][3]))

    def test_flags(self):
        for x, y, indices in [(1, 1, [0]), (-1, -1, [1]), (1, -1, [2, 4]),
                              (-1, 1, [3, 5]), (1, 0, [4]), (0, 1, [5])]:
            sh, sz = dict.fromkeys(range(120), 0), dict.fromkeys(range(120), 0)
            sh[120], sz[120] = x, y
            self.assertEqual(np.flatnonzero(hk.rank(sh, sz)[1][120][3]).tolist(), indices)

    def test_window(self):
        tr = np.array([1, 1.3, 1.1, 1, 1, 1, 1.2, .8, 1.4])
        eligible = np.ones(9, dtype=bool)
        eligible[1] = False
        base = hk.windows(tr, eligible, 1)
        late = hk.windows(tr, eligible, 2)
        self.assertAlmostEqual(base[0], 1.1 * 1.2 - 1)
        self.assertAlmostEqual(late[0], 1.2 * .8 - 1)
        self.assertEqual(np.flatnonzero(np.isfinite(base)).tolist(), [0, 2])
        self.assertEqual(np.flatnonzero(np.isfinite(late)).tolist(), [0])

    def test_cash_and_rollover(self):
        tr = np.full(12, 1.01)
        events = np.arange(12) < 6
        acct, nav = hk.account(tr, events, 1, .001, 1)
        factor = 1.01**5 * .999 / 1.001
        self.assertAlmostEqual(nav[1], (1/1.001 + 4)/5)
        self.assertAlmostEqual(nav[-1], (factor**2 + 4*factor)/5)
        self.assertEqual(acct["peak_sleeves"], 5)
        np.testing.assert_array_equal(hk.account(tr, np.zeros(12, bool), 1, .001, 1)[1], 1)

    def test_match_uses_event_weights_and_nonhits(self):
        gross = np.array([.1, .2, .3, .7, .5, .9, .4, np.nan])
        groups = np.array([6, 6, 6, 7, 7, 7, 9, 6])
        hits = np.array([1, 1, 0, 1, 0, 0, 0, 0], bool)
        match = hk.matched(gross - .01, gross, hits, groups)
        self.assertAlmostEqual(match["control_gross"], (.3*2 + .7)/3)
        self.assertAlmostEqual(match["event_net"], 1/3 - .01)

    def test_hac_joint_covariance_and_calendar(self):
        gross = np.full(30, np.nan)
        gross[[0, 1, 4, 10, 11, 29]] = [.01, .1, -.1, .03, -.02, .2]
        net = hk.after_fee(gross, .001)
        hits = np.isin(np.arange(30), [0, 4, 29])
        result = hk.hac(net, gross, hits)
        a = np.where(hits, (net - net[hits].mean()) / 3, 0)
        b = np.nan_to_num((gross - np.nanmean(gross))/6)
        # Bartlett HAC equals squared 11-day rolling sums with zero padding / 11.
        expected = np.linalg.norm(np.convolve(a-b, np.ones(11))) / math.sqrt(11)
        self.assertAlmostEqual(result["se"], expected)
        self.assertAlmostEqual(result["t"], (net[hits].mean() - np.nanmean(gross))/expected)

    def test_holm(self):
        np.testing.assert_allclose(hk.holm([.4, .009, .01, .1, .02, .95]),
                                   [ .8, .054, .054, .3, .08, .95])

    def test_snapshot_and_every_event(self):
        summary, detail = hk.run()
        daily = detail["daily"]
        self.assertEqual((daily[0][0], daily[-1][0]), ("2017-06-21", hk.END))
        self.assertIsNone(next(r for r in daily if r[0] == "2025-02-04")[3])
        for i, row in enumerate(daily):
            for lag, col in [(1, 5), (2, 8)]:
                if row[col] is not None:
                    value = math.prod(1 + d[1] for d in daily[i+lag+1:i+lag+6])
                    self.assertAlmostEqual(row[col], value-1)
                    self.assertAlmostEqual(row[col+1], value*.999/1.001-1)
        for j, rule in enumerate(summary["rules"].values()):
            sleeves = [1.] * 5
            for i, row in enumerate(daily):
                if row[4][j] == "1" and row[6] is not None:
                    sleeves[i%5] *= 1 + row[6]
            self.assertAlmostEqual(sum(sleeves)/5, daily[-1][10+j])
            self.assertEqual(rule["base"]["n"], rule["match"]["n"])
            self.assertEqual(rule["base"]["n"]*5, rule["base"]["account"]["invested_sleeve_days"])


if __name__ == "__main__":
    unittest.main()
