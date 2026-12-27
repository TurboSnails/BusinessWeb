import gzip
import json
import unittest

import numpy as np

from run291 import ROOT, account, holm, passes, perf, prices, select, state, uncertainty


class Check(unittest.TestCase):
    def test_ex_dividend_only_while_owned(self):
        p = np.ones(8) * 100
        c = np.array([0, 5, 1, 0, 0, 2, 7, 0])
        self.assertAlmostEqual(perf((p, p, c), 0, cost=0), 300)
        self.assertAlmostEqual(perf((p, p, c), 0, 1, 0), 900)
        self.assertAlmostEqual(perf((p, p, c), 0), ((99.95 + 3) / 100.05 - 1) * 1e4)

    def test_separation_and_ties(self):
        p = np.array([1, 2, 6, 7, 12, 13, 14, 15, 16, 24, 25, 26, 27, 32, 41, 280])
        both, old = select(20, p, np.zeros((300, 4)))
        self.assertEqual(both, [1, 7, 13])
        self.assertEqual(old, both)
        both, old = select(5, p, np.zeros((300, 4)))
        self.assertEqual(both, [12, 24, 32])
        self.assertEqual(old, [])

    def test_state_has_no_future(self):
        days, v, q = prices()
        signs, f = state(v, q)
        i = days.index("2013-05-13")
        self.assertEqual(signs[i : i + 2, 1].tolist(), [0, 0])
        v[i + 2 :, :] *= 2
        for a, b, c in q.values():
            b[i + 2 :] *= 3
        changed, g = state(v, q)
        np.testing.assert_array_equal(changed[: i + 2], signs[: i + 2])
        np.testing.assert_array_equal(g[: i + 2], f[: i + 2])

    def test_deploy_again_only_after_exit(self):
        p = np.full(11, 100.0)
        events = [{"i": i, "net": 0.0} for i in (0, 4, 5)]
        a = account(
            (p, p * 1.0005 / 0.9995, p * 0),
            events,
            [f"2026-01-{i:02d}" for i in range(1, 12)],
        )
        self.assertEqual(a["n"], 2)
        self.assertNotIn("equity", events[1])
        self.assertAlmostEqual(a["end"], 1)

    def test_holm(self):
        np.testing.assert_allclose(
            holm([0.02, 0.01, 0.6, 0.015]), [0.045, 0.04, 0.6, 0.045]
        )

    def test_hac(self):
        score = np.zeros(70)
        score[[10, 11]] = [5, -5]
        stats = uncertainty(score, 3, 2)
        self.assertAlmostEqual(stats["se"] ** 2, (50 - 50 * 20 / 21) / 4)

    def test_gate(self):
        r = json.loads((ROOT / "results.json").read_bytes())["rules"]["upSPY"]
        self.assertFalse(passes(r))
        for k in ("prior", "early", "late", "drop5"):
            r[k]["avg"] = 1
        r.update(t=3, holm=0.05, double=1, delayed=1, diff=10)
        self.assertTrue(passes(r))
        r["prior"]["n"] = 99
        self.assertFalse(passes(r))

    def test_peer_timing_and_signals(self):
        days, v, q = prices()
        signs, _ = state(v, q)
        archive = json.loads(gzip.decompress((ROOT / "trades.json.gz").read_bytes()))
        for key, rows in archive["events"].items():
            s = 1 if key.startswith("up") else -1
            for r in rows:
                i = r["i"]
                self.assertLess(i + 6, len(days))
                self.assertEqual(signs[i].tolist(), [s, -s])
                for j in r["peers"]:
                    self.assertEqual(signs[j].tolist(), [s, s])
                for j in r["past"]:
                    self.assertLess(j + 5, i)
