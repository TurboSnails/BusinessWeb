import io
import unittest
from dataclasses import replace
from decimal import Decimal

from replica360 import (
    Bar,
    Stock,
    closest,
    eligible,
    execute,
    read_panel,
    replay,
    returns,
    scores,
)

D = Decimal
BASE = Bar(D(100), D(100), 50_000_000, 0, 0, D(0), D(0), D(0), True, True)


class PanelTest(unittest.TestCase):
    def test_unsorted_panel_gaps_bad_quotes_and_missing_flow(self):
        stream = io.StringIO(
            "date,code,o,h,l,c,vol,amt,F,T,D,A,pre,ref,base\n"
            "20250103,1001,10,11,9,10,1,50000000,0,,0,0,0,0,0\n"
            "20250102,1002,10,10,9,11,1,50000000,0,0,0,0,0,0,0\n"
            "20250102,0050,10,10,9,10,1,50000000,0,0,0,0,0,0,0\n"
        )
        dates, bars = read_panel(stream)
        self.assertEqual(dates, ["20250102", "20250103"])
        self.assertEqual(set(bars), {"1001", "1002"})
        self.assertIsNone(bars["1001"][0])
        self.assertFalse(bars["1001"][1].complete)
        self.assertFalse(bars["1002"][0].valid)

    def test_windows_and_cutoffs(self):
        # First day only needs valid price and volume. No required candle count.
        history = [replace(BASE, complete=False, pre=D(1), amount=1)] + [BASE] * 10
        self.assertIsNotNone(eligible("1001", history))
        self.assertIsNone(eligible("1001", [None] + history[1:]))
        for bad in (
            None,
            history[0],
            replace(BASE, pre=D(1)),
            replace(BASE, complete=False),
            replace(BASE, close=D("110.1001")),
        ):
            self.assertIsNone(eligible("1001", history[:-1] + [bad]))
        self.assertIsNotNone(
            eligible("1001", history[:-1] + [replace(BASE, close=D("110.1"))])
        )
        self.assertIsNone(eligible("1001", [replace(BASE, amount=49_999_999)] * 11))
        for price, ok in [("10", True), ("9.99", False)]:
            self.assertEqual(
                eligible("1001", [replace(BASE, close=D(price))] * 11) is not None, ok
            )


class SelectionTest(unittest.TestCase):
    def test_new_and_persistent_buying(self):
        buy = replace(BASE, trust=10)
        sell = replace(BASE, trust=-1)
        self.assertEqual(scores([buy] * 4 + [BASE]), {})
        self.assertEqual(scores([BASE, sell, BASE, sell, buy]), {"A": 1000, "B": 1000})
        self.assertEqual(scores([buy] * 3 + [BASE, buy]), {"A": 1000})
        five = [replace(buy, close=D(99), foreign=-1)] + [buy] * 4
        self.assertEqual(scores(five), {"A": 1000, "C": 4990, "D": 4990})
        five[-1] = replace(buy, foreign=1)
        self.assertEqual(scores(five), {"A": 1000, "C": 4990})

    def test_daily_top_five_tie_and_control_reuse(self):
        dates = list(range(20))
        bars = {
            str(i): [BASE] * 10 + [replace(BASE, trust=10)] + [BASE] * 9
            for i in range(1006, 1000, -1)
        }
        trades = list(replay(dates, bars))
        self.assertEqual(
            [(r[0], r[1], r[2], r[3]) for r in trades],
            [(10, rule, str(i), "1006") for rule in "AB" for i in range(1001, 1006)],
        )
        self.assertTrue(all(r[4:8] == r[8:] for r in trades))
        self.assertEqual(list(replay(dates[:-1], bars)), [])
        unmatched = next(replay(dates, {"1001": bars["1001"]}))
        self.assertEqual((unmatched[3], *unmatched[8:]), ("",) * 5)

    def test_controls_can_be_from_another_top_five(self):
        new = [BASE] * 10 + [replace(BASE, trust=3)] + [BASE] * 9
        repeat = [replace(BASE, trust=4)] * 20
        rows = list(replay(list(range(20)), {"1001": new, "1002": repeat}))
        self.assertEqual(
            [(r[1], r[2], r[3]) for r in rows],
            [
                ("A", "1002", ""),
                ("A", "1001", ""),
                ("B", "1001", "1002"),
                ("C", "1002", "1001"),
            ],
        )

    def test_match_limits_log_distance_and_code_tie(self):
        target = Stock("2000", 1, D(1), D(1), 150_000_000)
        edge = Stock("1000", 1, D(-3), D(3), 50_000_000)
        self.assertEqual(closest(target, [edge]), "1000")
        self.assertEqual(
            closest(
                target,
                [
                    replace(edge, direction=0),
                    replace(edge, one=D("3.01")),
                    replace(edge, ten=D("-3.01")),
                    replace(edge, liquidity=450_000_001),
                ],
            ),
            "",
        )
        # A factor of two gives squared distance .398, smaller than .7 squared.
        a = replace(target, code="1002", liquidity=300_000_000)
        b = replace(target, code="1001", one=D("2.4"))
        self.assertEqual(closest(target, [a, b]), "1002")
        self.assertEqual(closest(target, [a, replace(a, code="1001")]), "1001")


class ExecutionTest(unittest.TestCase):
    def test_entry_and_exit_boundaries(self):
        history = [BASE] * 10
        for invalid in (
            None,
            replace(BASE, opening=D(0)),
            replace(BASE, opening=D(109)),
        ):
            history[1] = invalid
            self.assertEqual(execute(history, 1), (0, 0, 0))
        history[1] = BASE
        history[6:9] = [replace(BASE, opening=D(91))] * 3
        self.assertEqual(execute(history, 1), (-100,) * 3)
        history[8] = replace(BASE, opening=D(92))
        self.assertEqual(execute(history, 1)[0], -8)
        history[6:8] = [None, None]
        self.assertEqual(execute(history, 1), (-100,) * 3)

    def test_corporate_actions_and_deferred_exit(self):
        history = [BASE] * 10
        history[1] = replace(BASE, base=D(110), opening=D(110), pre=D(121), ref=D(110))
        history[4] = replace(BASE, pre=D(110), ref=D(100))
        history[6] = replace(BASE, base=D(110), opening=D(100))
        history[7] = replace(BASE, base=D(80), opening=D(88), pre=D(100), ref=D(80))
        history[8] = replace(BASE, pre=D(200), ref=D(100))
        self.assertEqual(execute(history, 1)[0], 10)

    def test_costs_and_lag_shift_both_legs(self):
        history = [BASE] * 10
        history[2] = replace(BASE, opening=D(105))
        history[6] = replace(BASE, opening=D(110))
        history[7] = replace(BASE, opening=D(105))
        gross, net, stress, late = returns(history, 0)
        self.assertEqual(gross, 10)
        self.assertAlmostEqual(net, 110 * 0.999 * 0.995575 / 1.001 / 1.001425 - 100)
        self.assertAlmostEqual(stress, 110 * 0.998 * 0.995575 / 1.002 / 1.001425 - 100)
        self.assertAlmostEqual(late, 100 * 0.999 * 0.995575 / 1.001 / 1.001425 - 100)


if __name__ == "__main__":
    unittest.main()
