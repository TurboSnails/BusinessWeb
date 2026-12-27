"""Regression and independent aggregation checks for L-301."""

import gzip
import hashlib
import json
import unittest

import numpy as np
import pandas as pd

from audit301 import records
from capacity301 import batch
from panel301 import DAYS, HERE, build, source
from venue301 import blocks


class Panel(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.x = source()

    def test_retrieval_timestamp(self):
        def digest(time, price):
            h = hashlib.sha256()
            records(json.dumps({"time": time, "result": {"list": [[1, price]]}}), h)
            return h.hexdigest()

        self.assertEqual(digest(1, 20), digest(2, 20))
        self.assertNotEqual(digest(1, 20), digest(1, 21))

    def test_gaps(self):
        m = json.loads((HERE / "sources.json").read_text())
        p = json.loads(gzip.decompress((HERE / "patch.json.gz").read_bytes()))
        want = {(x["url"].split("symbol=")[1][:3], t) for x in m for t in x["absent"]}
        self.assertEqual(len(want), 2400)
        self.assertEqual(want, {(r[0], r[2]) for a in p for r in a["rows"]})
        self.assertEqual(sum(len(x["outside"]) for x in m), 2400)

    def test_panel(self):
        for c in ["BTC", "ETH"]:
            d, high, meta = build(c, self.x)
            self.assertEqual(meta["hours"], 46752)
            self.assertEqual(meta["funding"], 5844)
            self.assertTrue(d.index.equals(DAYS))
            self.assertEqual(
                meta["missing"].get("spot17", []), ["2023-05-20"] if c == "BTC" else []
            )
            self.assertEqual(len(high), 24 * len(d))

    def test_boot_calendar(self):
        idx = blocks()
        self.assertEqual(idx.shape, (19999, 64))
        self.assertEqual(set(idx.flat), set(range(17, 81)))
        self.assertTrue((np.diff(idx[:, :63].reshape(-1, 7), axis=1) % 64 == 1).all())


class Output(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.r = json.loads((HERE / "results.json").read_text())
        cls.e = pd.read_csv(HERE / "events.csv.gz", parse_dates=["day"])
        cls.orders = pd.read_csv(HERE / "orders.csv.gz")
        cls.a = json.loads((HERE / "audit.json").read_text())

    def test_causality(self):
        x = source()
        for c in self.r:
            d, _, _ = build(c, x)
            e = self.e[(self.e.coin == c) & (self.e.hour == 17)].set_index("day")
            self.assertEqual(e.index.tolist(), list(DAYS[:-10]))
            np.testing.assert_array_equal(d.f.iloc[:-10].round(8) > 0.00036, e.active)
            cash = sum(d.cash.shift(-j) for j in range(1, 11))
            np.testing.assert_allclose(cash.iloc[:-10], e.cash, atol=1e-9)

    def test_stats(self):
        for c, r in self.r.items():
            e = self.e[
                (self.e.coin == c)
                & (self.e.hour == 17)
                & ~self.e.missIn
                & ~self.e.missOut
            ].set_index("day")
            score = np.zeros(64)
            for mode, flag in [("net", True), ("delta", False)]:
                v = e[e.active == flag].net
                for day, y in v.items():
                    score[12 * (day.year - 2021) + day.month - 8] += (
                        (y - v.mean()) / len(v) * (1 if flag else -1)
                    )
                se = np.linalg.norm(np.convolve(score, np.ones(7))) / np.sqrt(7)
                self.assertAlmostEqual(r[mode]["mean"] / se, r[mode]["t"])
            self.assertAlmostEqual(r["base"]["mean"], e[e.active].net.mean())
            self.assertFalse(r["watch"])
            self.assertEqual([g for g, v in r["gates"].items() if not v], ["profit"])

    def test_matching(self):
        for c, r in self.r.items():
            same = r["same"]
            for k in ["bybit", "binance"]:
                pairs = [
                    v[k] for name, v in same["groups"].items() if name in ["both", k]
                ]
                n = sum(z["n"] for z in pairs)
                self.assertEqual(n, same[k]["n"])
                self.assertAlmostEqual(
                    sum(z["unit"] * z["n"] for z in pairs) / n, same[k]["mean"]
                )
            self.assertEqual(same["matched"], 1934 if c == "BTC" else 1936)

    def test_accounts(self):
        for (c, k), b in self.orders.groupby(["coin", "mode"]):
            s = self.r[c]["accounts"][k]
            self.assertTrue((b.date.values[1:] > b.exit.values[:-1]).all())
            np.testing.assert_allclose(b.funding + b.basis - b.fees, b.pnl)
            self.assertAlmostEqual(s["profit"], b.pnl.sum())
            self.assertAlmostEqual(
                s["cagr"], (b.nav.iloc[-1] / 10000) ** (365.25 / 1947) - 1
            )
            self.assertLess(self.a[c]["maxPnlError"], 1e-7)
            self.assertLess(self.a[c]["maxReturnError"], 1e-11)
            if k == "local":
                units = b.quantity * (100 if c == "ETH" else 1000)
                np.testing.assert_allclose(units, units.round())

    def test_thin_fills(self):
        w = pd.DataFrame(
            {
                "spot": [1000] * 3,
                "perp": [1001] * 3,
                "offset": [0, 1, 2],
                "volS": [1, 2, 4],
                "volP": [2, 1, 1],
            }
        )
        n, cash, i = batch(w, 2, 100, True)
        self.assertEqual((n, i), (2, 1))
        self.assertAlmostEqual(cash, 0.02 * (1 - 1.15 - 0.7007))
        w.loc[0, "spot"] = float("nan")
        self.assertEqual(batch(w, 2, 100, False)[2], 2)

    def test_replay(self):
        raw = pd.read_csv(HERE / "capacity.csv")
        self.assertTrue(
            (raw.entry <= raw.target).all() and (raw.entry == raw.exitQty).all()
        )
        self.assertEqual((raw.lastSell >= 12).sum(), 2)
        for c, b in raw.groupby("coin"):
            s = json.loads((HERE / "capacity.json").read_text())[c]["all"]
            self.assertAlmostEqual(s["net"], b.pnl.sum())
            self.assertAlmostEqual(s["fill"], b.entry.sum() / b.target.sum())
            self.assertEqual(sum(b.volumeShare > 1), self.a[c]["overFull"])


if __name__ == "__main__":
    unittest.main()
