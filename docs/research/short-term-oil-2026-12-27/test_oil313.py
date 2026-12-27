"""Independent recomputation on the same archived releases and market feeds."""

import gzip
import json
import unittest
from datetime import UTC, date, datetime
from statistics import mean

import numpy as np

from oil313 import ROOT, group, holm, leg, market, news, read


class Review(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.rows = json.loads(gzip.decompress((ROOT / "events.json.gz").read_bytes()))
        cls.stats = json.loads((ROOT / "results.json").read_bytes())["stats"]
        cls.curves = json.loads(
            gzip.decompress((ROOT / "accounts.json.gz").read_bytes())
        )

    def test_calendar(self):
        self.assertEqual(len(news()), 776)
        self.assertEqual(len(self.rows), 775)
        self.assertEqual(news()[-1]["day"], "2026-11-25")
        self.assertEqual(len({x["week"] for x in news()}), 776)
        self.assertEqual(group(0, 0), "UU")
        self.assertEqual(group(-1, 0), "DU")
        self.assertEqual(group(0, -1), "UD")
        self.assertEqual(
            sum(date.fromisoformat(x["day"]).weekday() != 2 for x in self.rows), 116
        )

    def test_vintage(self):
        e = {x["day"]: x for x in news()}
        self.assertEqual(e["2019-07-03"]["week"], "2019-06-28")
        self.assertEqual(e["2019-07-03"]["oil"], -1100)
        self.assertEqual(e["2023-12-28"]["oil"], -6911)
        self.assertEqual(e["2016-10-13"]["oil"], 4900)
        self.assertEqual(e["2023-11-15"]["week"], "2023-11-10")
        self.assertEqual(e["2022-06-29"]["week"], "2022-06-24")
        for row in self.rows:
            d = row["day"]
            _, t = read_table["pdf"].get(d, read_table["reports"][d])
            self.assertEqual(
                row["group"],
                ("DU"[float(t[1][3]) >= 0])
                + ("DU"[float(t[2][3]) + float(t[3][3]) >= 0]),
            )

    def test_returns(self):
        x = read("xle")["chart"]["result"][0]
        dates = [
            datetime.fromtimestamp(t, UTC).date().isoformat() for t in x["timestamp"]
        ]
        q = x["indicators"]["quote"][0]
        dc = read("xdiv")["cash"]["XLE"]
        sd = read("sdiv")["cash"]
        spy = read("spy")["rows"]
        for e in self.rows:
            j = dates.index(e["day"])
            for k in (1, 2):
                a, h, b = dates[j + k : j + k + 3]
                px = q["open"][j + k]
                sell = q["close"][j + k + 2]
                dividend = sum(
                    dc.get(d, [0])[0] / (2 if d < "2025-12-05" else 1) for d in (h, b)
                )
                net = ((sell * 0.9995 + dividend) / (px * 1.0005) - 1) * 10000
                bench = (
                    (spy[b][1] + sd.get(h, 0) + sd.get(b, 0)) / spy[a][0] - 1
                ) * 10000
                self.assertAlmostEqual(net - bench, e["A" if k == 1 else "delayA"])
                if k == 1:
                    self.assertEqual((a, b), (e["start"], e["end"]))
                    self.assertAlmostEqual(net, e["net"])
                    self.assertAlmostEqual(
                        (sell + dividend - px) * 10000 / px,
                        sum(e["intraday"]) + sum(e["overnight"]),
                    )

    def test_ex_date(self):
        q = [{"o": 100, "c": 100, "div": i, "adj": 100, "split": 1} for i in (8, 1, 3)]
        self.assertAlmostEqual(leg(q, 0)["gross"], 400)
        self.assertEqual(
            [r["day"] for r in self.rows if r["x"]["qty"] == 2], ["2025-12-03"]
        )

    def test_quarter(self):
        for r in self.rows:

            def q(day):
                d = date.fromisoformat(day)
                return d.year, (d.month - 1) // 3

            ref = [
                x["x"]["gross"] - x["s"]["gross"]
                for x in self.rows
                if x["group"] != r["group"] and q(x["day"]) == q(r["day"])
            ]
            self.assertAlmostEqual(r["A"] - mean(ref), r["B"])

    def test_hac(self):
        self.assertEqual(
            holm({"a": 0.01, "b": 0.011, "c": 0.12}), {"a": 0.03, "b": 0.03, "c": 0.12}
        )
        weights = np.maximum(
            1 - np.abs(np.subtract.outer(np.arange(60), np.arange(60))) / 4, 0
        )
        rng = np.random.default_rng(313)
        blocks = rng.integers(60, size=(49999, 15))
        for g, s in self.stats.items():
            events = [x for x in self.rows if x["group"] == g]
            for k in ["A", "B"]:
                obs = mean(r[k] for r in events)
                qs = [[r[k] - obs for r in events if r["q"] == i] for i in range(60)]
                u = np.array([sum(a) for a in qs])
                n = np.array([len(a) for a in qs])
                self.assertAlmostEqual(
                    obs * len(events) / (u @ weights @ u) ** 0.5, s[k]["t"]
                )
                totals = sum(np.roll(u - obs * n, -j) for j in range(4))
                self.assertAlmostEqual(
                    (1 + sum(totals[blocks].sum(axis=1) >= 0)) / 50000, s[k]["p"]
                )

    def test_account(self):
        cal, books = market()
        raw = read("xdiv")["cash"]["XLE"]
        for g, s in self.stats.items():
            balance = 100000
            last = ""
            owed = []
            values = dict(self.curves[g])
            executed = 0
            for r in self.rows:
                if r["group"] != g or r["start"] <= last:
                    continue
                last = r["end"]
                executed += 1
                px = r["x"]["entry"]
                frozen = sum(v for t, v in owed if t > r["start"])
                qty = int((balance - frozen) / (px * 1.0005))
                balance -= qty * px * 1.0005
                for d in cal[r["j"] : r["j"] + 3]:
                    if d != r["start"]:
                        if d == "2025-12-05":
                            qty *= 2
                        if d in raw:
                            dv, pay = raw[d]
                            balance += qty * dv
                            owed.append((pay, qty * dv))
                    mark = books["xle"][cal.index(d)]["c"] * qty
                    if d == last:
                        balance += mark * 0.9995
                    self.assertAlmostEqual(
                        balance if d == last else balance + mark, values[d], places=5
                    )
            self.assertEqual(executed, s["account"]["count"])
            self.assertAlmostEqual(balance, s["account"]["end"])
            v = np.array(list(values.values()))
            self.assertAlmostEqual(
                (v / np.maximum.accumulate(v) - 1).min(), s["account"]["dd"]
            )
            self.assertFalse(s["keep"])

    def test_news_gap(self):
        best = max((r for r in self.rows if r["group"] == "DD"), key=lambda v: v["net"])
        self.assertEqual(best["end"], "2020-11-09")
        self.assertGreater(best["overnight"][-1], best["net"])


read_table = read("eia")
if __name__ == "__main__":
    unittest.main()
