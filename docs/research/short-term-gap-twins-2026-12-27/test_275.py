import unittest
from collections import Counter
from itertools import combinations

import numpy as np
import twins275 as sim
from check275 import conditional, fill, probs, replay


def ticket(d=0, code="001", **changes):
    return {
        "code": code,
        "signal": "2018-01-01",
        "buy": d,
        "sell": d + 10,
        "live": True,
        "op": 10.0,
        "ref": 10.0,
        "adj": 20.0,
        "mark": [20.0] * 10,
        "bfee": 0.00026,
        "sfee": 0.00126,
        "bslip": 0.001,
        "sslip": 0.001,
        "exit": 22.0,
        **changes,
    }


class Accounting(unittest.TestCase):
    def test_probabilities(self):
        for n in range(1, 9):
            for k in range(n + 1):
                for slots in (0, 2, 5):
                    all_cases = list(combinations(range(n), k))
                    avg = [
                        sum(i in c[:slots] for c in all_cases) / len(all_cases)
                        for i in range(n)
                    ]
                    np.testing.assert_allclose(avg, probs(n, k, slots), atol=1e-14)

    def test_liquidity(self):
        z = conditional(9, 7, 5, Counter([0, 7]))
        np.testing.assert_allclose(z["L"], [1] * 5 + [0] * 4)
        np.testing.assert_allclose(z["D"], np.array(z["S"]) * 0.5)
        self.assertEqual(conditional(1, 1, 1, Counter([1]))["L"], [1])

    def test_permute(self):
        names = [
            {"buy": d, "strict": bool(flag), "signal": str(y) + "-01-01"}
            for y, d, flags in [(2018, 0, [0, 0]), (2018, 1, [1, 0]), (2019, 2, [1, 1])]
            for flag in flags
        ]
        picks, _ = sim.schedule(names)
        self.assertTrue(picks["D"][4:].all())
        self.assertTrue((picks["D"][:4].sum(0) == 1).all())
        self.assertTrue(picks["L"][2].all())
        self.assertTrue(not picks["S"][:2].any())

    def test_rounding(self):
        self.assertEqual(fill(ticket(), 20000)[0], 1800)
        self.assertEqual(fill(ticket(op=10.51), 20000)[0], 0)
        self.assertEqual(fill(ticket(op=10.50), 20000)[0], 1800)
        self.assertEqual(fill(ticket(code="688001"), 2000)[0], 0)
        self.assertEqual(fill(ticket(live=False), 20000)[0], 0)

    def test_transfer(self):
        n, paid, rec, gross = fill(ticket(), 20000)
        self.assertEqual(gross, n)
        self.assertLess(rec - paid, gross)
        self.assertAlmostEqual(paid, 18000 * 1.00101 + 5)

    def test_same_day_cash(self):
        data = {
            "days": [f"2018-01-{i + 1:02d}" for i in range(22)],
            "orders": [ticket(), ticket(10), ticket(11)],
        }
        pick = np.array([[1, 0], [1, 1], [1, 1]], bool)
        vector, _ = sim.replay(data, pick)
        for i in range(2):
            single, trades, _ = replay(data, pick[:, i])
            self.assertEqual(len(trades), 2 - i)
            for k, v in single.items():
                self.assertAlmostEqual(vector[k][i], v)

    def test_delay(self):
        data = {
            "days": [f"2018-01-{i + 1:02d}" for i in range(14)],
            "orders": [ticket(sell=13, mark=[19.0] * 13)],
        }
        stats, history = sim.replay(data, np.ones((1, 3), bool))
        self.assertEqual(
            [r[2][0] for r in history if isinstance(r[0], str)], [17100.0] * 13 + [0]
        )
        self.assertTrue((stats["dd"] < 0).all())


if __name__ == "__main__":
    unittest.main()
