"""Replay endpoint selection, fills, nav, correlated inference without using the strategy engine."""

import json
import unittest

import numpy as np

from world280 import HERE, MARKETS, clean, eligible, holm, leg, read


class World(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.db = read("markets.json.gz")
        cls.cal = read("calendar.json.gz")["days"]
        cls.details = read("windows.json.gz")
        cls.s = json.loads((HERE / "results.json").read_text())
        cls.c = read("checks.json.gz")

    def test_delay(self):
        d = list(range(18))
        b = {i: [10, 10, 10, 10, 2, 10] for i in d}
        b[6][4] = 0
        b[7][3] = 11
        self.assertEqual(leg(d, b, {0: 3, 7: 2, 8: 1, 9: 4}, 0, 6, "cash")["exit"], 8)
        self.assertAlmostEqual(
            leg(d, b, {0: 3, 7: 2, 8: 1, 9: 4}, 0, 6, "cash")["g"], 0.3
        )
        self.assertEqual(leg(d, b, {}, 6, 10)["n"], 0)
        self.assertEqual(leg(d, {0: b[0]}, {}, 0, 6)["n"], -1)

    def test_actions(self):
        for k, (f, _, _) in MARKETS.items():
            bars, div, _ = clean(k, self.db[f])
            prices = [v[5] for d, v in bars.items() if v[5] and d >= "2013-12"]
            self.assertLess(
                max(abs(np.diff(prices) / prices[:-1])), 0.25 if k == "KR" else 0.18
            )
            if k == "TW":
                self.assertAlmostEqual(div["2014-10-24"], 0.3875)
            if k == "JP":
                self.assertAlmostEqual(div["2015-07-10"], 2.3)
            if k == "UK":
                self.assertAlmostEqual(
                    bars["2014-02-25"][1]
                    * (
                        1
                        - bars["2014-02-25"][5]
                        / bars["2014-02-25"][1]
                        * bars["2014-02-26"][1]
                        / bars["2014-02-26"][5]
                    ),
                    2.53,
                )

    def test_replay(self):
        for k, (f, _, cal) in MARKETS.items():
            # Shared split and dividend normalization, independent trading, grouping and valuation.
            bars = clean(k, self.db[f])[0]
            ds = set(self.cal[cal])
            if k == "IN":
                ds.update(t for t, v in bars.items() if (v[4] or 0) > 0)
            ds = sorted(ds)
            ends = {t[:7]: j for j, t in enumerate(ds)}
            live = {
                d: v
                for d, v in bars.items()
                if None not in v
                and min(v) > 0
                and v[3] <= v[0] <= v[2]
                and v[3] <= v[1] <= v[2]
            }
            cases = self.details["results"][k]
            nav = [100.0]
            self.assertEqual(len(cases["main"]), 154)
            for month, group, op in zip(
                self.details["months"],
                cases["main"],
                cases["checks"]["opens"],
                strict=True,
            ):
                for shift, trades in enumerate([group, op]):
                    for i, t in enumerate(trades):
                        a = ends[month] - 16 + 6 * i + shift
                        self.assertEqual((ds[a], ds[a + 6]), (t["buy"], t["sell"]))
                        if ds[a] not in live:
                            self.assertIsNone(t["delay"])
                            self.assertEqual(t["n"], 0)
                            continue
                        j = next(h for h in range(a + 6, a + 17) if ds[h] in live)
                        self.assertEqual(ds[j], t["exit"])

                        def value(idx, shift=shift, live=live, ds=ds):
                            v = live[ds[idx]]
                            return v[5] if not shift else v[5] / v[1] * v[0]

                        units = nav[-1] / value(a) / 1.0008
                        end = units * value(j) * 0.9992
                        self.assertAlmostEqual(end / nav[-1] - 1, t["n"])
                        if not shift and i == 2:
                            for h in range(a, j + 1):
                                if ds[h] in live:
                                    mark = units * value(h)
                                nav.append(end if h == j else mark)
                                self.assertAlmostEqual(nav[-1], cases["nav"][ds[h]])
            summary = self.s["markets"][k]
            self.assertAlmostEqual(
                summary["dd_pct"], 100 * (np.min(nav / np.maximum.accumulate(nav)) - 1)
            )
            self.assertAlmostEqual(summary["terminal"], nav[-1])

    def test_stats(self):
        rng = np.random.default_rng(280)
        ix = (rng.integers(154, size=(19999, 22, 1)) + np.arange(7)) % 154
        xs = []
        for cases in self.details["results"].values():
            g = np.array([[t["g"] for t in row] for row in cases["main"]])
            r = np.array([row[2]["n"] for row in cases["main"]])
            xs.append(np.stack([r, r - g[:, :2].mean(1), r - g[:, 0]], axis=1))
        for x, s in zip(
            [*xs, np.mean(xs, axis=0)],
            [*self.s["markets"].values(), self.s["pooled"]],
            strict=True,
        ):
            mu = x.mean(0)
            np.testing.assert_allclose(mu * 1e4, s["mean"])
            for col, avg, p, t in zip(x.T, mu, s["p"], s["t"], strict=True):
                # Bartlett covariance via overlapping padded sums
                v = np.convolve(col - avg, np.ones(7))
                self.assertAlmostEqual(col.sum() * np.sqrt(7) / np.linalg.norm(v), t)
                hits = np.sum(col[ix].mean((1, 2)) >= 2 * avg)
                self.assertEqual((hits + 1) / 20000, p)

    def test_holm(self):
        np.testing.assert_allclose(
            holm([0.015, 0.001, 0.8, 0.1]), [0.045, 0.004, 0.8, 0.2]
        )
        for s in self.s["markets"].values():
            self.assertFalse(s["observe"])
            self.assertEqual(s["holm"], 1)
        mock = dict(self.s["markets"]["IN"], holm=0.01, t=[4, 4, 4])
        self.assertFalse(eligible(mock, False))
        mock["diagnostics"] = {k: [1.0, 1.0, 1.0] for k in mock["diagnostics"]}
        self.assertTrue(eligible(mock, False))
        self.assertFalse(eligible(mock, True))

    def test_attribution(self):
        for s in self.c["attribution"].values():
            a, b, c = np.array(s["both"])
            np.testing.assert_allclose(a + s["entry_bp"], b)
            np.testing.assert_allclose(b + s["exit_bp"], c)
        s = self.c["attribution"]["IN"]
        self.assertEqual(s["n"], 154)
        for i, key in [(0, "main"), (2, "opens")]:
            r = self.details["results"]["IN"]
            groups = r["main"] if key == "main" else r["checks"][key]
            c, p, r = np.mean([[t["n"] for t in g] for g in groups], axis=0) * 1e4
            np.testing.assert_allclose(s["both"][i], [c, p, r, r - (c + p) / 2, r - c])

    def test_nav(self):
        raw = read("nav.json.gz")
        matched = read("matched.json.gz")
        z = []
        for m, v in matched.items():
            if m < "2014":
                continue
            a, _, b, c = [
                raw[v["code"]]["nav"][d] / (10 if d <= "2019-12-20" else 1)
                for d in v["days"]
            ]
            z.append([c / b - 1, c / b - v["nav"][1] / a])
        self.assertEqual(len(z), 152)
        stats = json.loads((HERE / "audit.json").read_text())["main"]["nav"]
        np.testing.assert_allclose(
            np.mean(z, axis=0) * 1e4, np.array(stats["mean_bp"])[[2, 4]]
        )


if __name__ == "__main__":
    unittest.main()
