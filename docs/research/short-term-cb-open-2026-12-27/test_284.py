import itertools
import unittest

import numpy as np

from bars284 import inspect
from path284 import HERE, NEW, UNIT, m, random_fails, replay, report, trade

G = m.read(HERE / "groups.json.gz")
NEW_G = [g for g in G if g[0]["day"] >= NEW]
P = m.read(HERE / "path.json")
B = m.read(HERE / "base.json.gz")
T = m.read(HERE / "trades.json.gz")


class TestReplay(unittest.TestCase):
    def test_counts(self):
        self.assertEqual((sum(map(len, G)), len(B), len(NEW_G)), (286, 280, 19))
        self.assertEqual(P["all"]["base"]["blocked"], 4)
        self.assertAlmostEqual(
            P["all"]["base"]["yuan"],
            m.read(HERE.parent / "short-term-cb-exit-2026-12-27/results.json")["PA"][
                "total"
            ],
        )

    def test_round(self):
        r = {"n": 10, "lo": 80000, "hi": 120000, "terminal": 110000, "coupon": UNIT}
        self.assertEqual(trade(r, 10000 * UNIT, 80000, 95000), ("skip", 0, 0))
        self.assertEqual(
            trade(r, 10000 * UNIT, 100000, 120000),
            ("blocked", 10 * (-10000 * 9985 - UNIT), 120000),
        )
        self.assertEqual(trade(r, 0, 100000, 100000)[0], "blocked")
        self.assertEqual(
            trade(r, 3 * UNIT, 100000, 100000), ("rebuy", -3 * UNIT, 100000)
        )

    def test_random(self):
        draws = {r["id"]: np.zeros(10000) for g in G for r in g}
        z = random_fails(G, draws)
        self.assertEqual(z["0.1"]["quantile"], [0, 0, 0])
        for g in G:
            for r in g:
                draws[r["id"]].fill(0.9)
        self.assertEqual(
            random_fails(G, draws)["0.5"]["quantile"], [P["all"]["base"]["yuan"]] * 3
        )

    def test_exhaustive_new(self):
        # Independent loop over globally chosen dates, no per-group optimization.
        rows = [r for g in NEW_G for r in g]
        self.assertEqual(len(rows), 24)
        for side in ("miss", "skip"):
            z = P["new"][side]
            for count in range(z["first"] + 1):
                worst = float("inf")
                for failures in itertools.combinations(range(24), count):
                    pos = set()
                    cash = {}
                    pnl = 0
                    for i, r in enumerate(rows):
                        key = (r["code"], r["end"])
                        if key in pos or (side == "skip" and i in failures):
                            continue
                        initial = cash.get(key, r["initial"] / UNIT)
                        proceeds = r["n"] * r["open"] * 0.9985 / 1000
                        buy = r["n"] * r["close"] * 1.0015 / 1000
                        if (
                            (side == "miss" and i in failures)
                            or r["close"] >= r["hi"]
                            or initial + proceeds < buy
                        ):
                            buy = r["n"] * (
                                r["terminal"] * 0.9985 / 1000 + r["coupon"] / UNIT
                            )
                            pos.add(key)
                        pnl += proceeds - buy
                        cash[key] = initial + proceeds - buy
                    worst = min(worst, pnl)
                self.assertAlmostEqual(worst, z["curve"][str(count)])

    def test_witness(self):
        for name, gs in [("new", NEW_G), ("all", G)]:
            for k in ("skip", "miss"):
                z = P[name][k]
                j = z["first"]
                self.assertEqual(j, len(z["witness"]))
                self.assertGreater(z["curve"][str(j - 1)], 0)
                self.assertEqual(report(replay(gs, **{k: z["witness"]})), z["at"])
                self.assertLessEqual(z["at"]["yuan"], 0)

    def test_grid(self):
        for name in ("all", "new"):
            for side in ("both", "sell"):
                z = P[name][side]
                i = z["first"]
                self.assertTrue(all(v["yuan"] > 0 for v in z["grid"][:i]))
                self.assertLessEqual(z["grid"][i]["yuan"], 0)
        self.assertEqual(len(P["all"]["both"]["jumps"]), 1)

    def test_inspect(self):
        r = next(x for x in B if x["id"] == "2022-11-18-113649")
        rows = m.read(HERE / "bars.json.gz")["60-113649"]["days"][r["day"]]
        self.assertEqual(inspect(r, 60, rows[:-1])["status"], "incomplete")
        self.assertEqual(
            inspect(dict(r, vol=r["vol"] * 2), 60, rows)["status"], "volume"
        )
        self.assertEqual(
            inspect(dict(r, open=r["open"] + 2), 60, rows)["status"], "price"
        )
        self.assertAlmostEqual(
            inspect(r, 60, rows)["both"], 260 * (147.824 * 0.9985 - 145.321 * 1.0015)
        )

    def test_pair(self):
        ids = {r["id"] for g in G for r in g}
        for pair in m.read(HERE / "pairs.json.gz"):
            self.assertTrue(pair["ids"])
            for k in pair["ids"]:
                self.assertNotIn(k, ids)
                self.assertEqual((k[:7], k[-6:]), (pair["id"][:7], pair["id"][-6:]))
            for key in ["target", "avg"]:
                self.assertAlmostEqual(sum(pair[key][:3]), pair[key][3])

    def test_bar_accounting(self):
        z = m.read(HERE / "summary.json")
        for key, t in T.items():
            self.assertEqual(len(t), 280)
            self.assertAlmostEqual(
                z[key]["other"] + z[key]["total"]["net"], P["all"]["base"]["yuan"]
            )
            self.assertEqual(z[key]["stale"], 0)
        self.assertEqual(z["60"]["total"]["n"], 71)
        self.assertLess(z["60"]["total"]["both"], 0)
