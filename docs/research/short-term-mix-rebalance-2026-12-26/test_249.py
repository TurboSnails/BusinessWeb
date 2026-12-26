"""Independent calendar, total-return, inference and cash reconstruction."""

import csv
import gzip
import json
import unittest

import numpy as np
import pandas as pd

from run249 import HERE, RULES, adjust, pick, read, signal, trade, value


class Cases(unittest.TestCase):
    def test_drift(self):
        dates = ["a", "b"]
        prices = {
            "SPY": {"a": (10, 10, 1, 5), "b": (10, 12, 1, 0)},
            "IEF": {"a": (10, 10, 1, 5), "b": (10, 10, 1, 1)},
        }
        x, y, w = signal(prices, dates, 0, 1)
        self.assertAlmostEqual(x, 0.2)
        self.assertAlmostEqual(y, 0.1)
        self.assertAlmostEqual(w, 72 / 116 - 0.6)
        self.assertEqual(pick(w, False), "IEF")
        self.assertEqual(pick(w, True), "SPY")
        self.assertEqual(pick(-w, True), "IEF")
        self.assertEqual(pick(0, False), "")

    def test_cash(self):
        tape = {"a": (100, 102, 1, 10), "c": (110, 120, 1, 2)}
        row = trade(tape, ["a", "b", "c"], 0, 1)
        self.assertEqual(row["end"], "c")
        self.assertEqual(row["cash"], 2)
        self.assertAlmostEqual(value(row, 0.01), (118.8 + 2 - 101) / 101)
        self.assertEqual(value(trade(tape, ["a", "b", "c"], 1, 2), 0.01), 0.0)

    def test_holm(self):
        base = {"n": 100, "main_book": {"n": 99, "profit": 5}, "net": 0.01}
        metrics = dict.fromkeys(
            ["early", "later", "SPY", "IEF", "trim", "double", "delay", "diff", "t"],
            4.0,
        )
        records = {
            i: {**base, "p": v, **dict.fromkeys("ABC", metrics)}
            for i, v in enumerate([0.5, 0.011, 0.01, 0.2])
        }
        adjust(records)
        np.testing.assert_allclose(
            [r["holm"] for r in records.values()], [0.5, 0.04, 0.04, 0.4]
        )
        self.assertTrue(records[1]["watch"])
        self.assertFalse(records[0]["watch"])


class Replay(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        with (HERE / "trades.csv").open() as file:
            cls.rows = list(csv.DictReader(file))
        cls.res = json.loads((HERE / "results.json").read_text())
        cls.books = json.loads(gzip.decompress((HERE / "books.json.gz").read_bytes()))
        cls.days = [s for s in read("calendar")["days"]["XNYS"] if s >= "2002-08-30"]
        cls.quotes = {k: read(k)["rows"] for k in ("SPY", "IEF")}
        cls.div = {
            "SPY": json.loads((HERE / "spy.json").read_text())["cash"],
            "IEF": read("cash")["IEF"]["div"],
        }
        cls.pos = {d: i for i, d in enumerate(cls.days)}

    def test_plan(self):
        for k in RULES:
            z = [
                r
                for r in self.rows
                if r["rule"] == k and r["offset"] == r["delay"] == "0"
            ]
            self.assertEqual(len(z), 290 if k[0] == "M" else 96)
            self.assertEqual(len({x["period"] for x in z}), len(z))
            for r in z:
                m = pd.Period(r["period"], freq="M")
                if k[0] == "Q":
                    self.assertEqual(m.month % 3, 0)
                prev = m - (1 if k[0] == "M" else 3)
                self.assertEqual(r["anchor"][:7], str(prev))
                self.assertNotEqual(self.days[self.pos[r["anchor"]] + 1][:7], str(prev))
                end = max(d for d in self.days if d.startswith(str(m)))
                i = self.pos[end]
                if r["period"] == "2012-10":
                    self.assertEqual(r["signal"], "2012-10-26")
                    if k == "MF":
                        self.assertEqual(r["entry"], "2012-10-30")
                        self.assertEqual(r["exit"], "")
                        self.assertEqual(float(r["net"]), 0)
                        continue
                else:
                    self.assertEqual(r["signal"], self.days[i - 2])
                self.assertEqual(
                    r["entry"], self.days[i - 1 if k.endswith("F") else i + 1]
                )
                self.assertEqual(r["exit"], self.days[i if k.endswith("F") else i + 2])

    def test_all_tickets(self):
        for r in self.rows:
            prior, signal_day, buy, sell = [
                r[f] for f in ["anchor", "signal", "entry", "exit"]
            ]
            self.assertLess(prior, signal_day)
            self.assertLess(signal_day, buy)
            amounts = {}
            values = {}
            for sym, v in [("SPY", 60.0), ("IEF", 40.0)]:
                prices = self.quotes[sym]

                def total(start, end, s=sym, tape=prices):
                    return tape[end][1] + sum(
                        x for d, x in self.div[s].items() if start < d <= end
                    )

                amounts[sym] = v * total(prior, signal_day) / prices[prior][1]
                if sell:
                    values[sym] = total(buy, sell) / prices[buy][0] - 1
            diff = amounts["SPY"] / sum(amounts.values()) - 0.6
            self.assertAlmostEqual(float(r["drift"]), diff, places=12)
            etf = "SPY" if (diff < 0) == r["rule"].endswith("F") else "IEF"
            self.assertEqual(r["choice"], etf)
            if not sell:
                continue
            self.assertAlmostEqual(
                float(r["A"]), 0.6 * values["SPY"] + 0.4 * values["IEF"]
            )
            self.assertAlmostEqual(
                float(r["B"]), values["SPY" if etf == "IEF" else "IEF"]
            )
            self.assertAlmostEqual(float(r["gross"]), values[etf])
            p = self.quotes[etf]
            for col, fee in [("net", 0.0005), ("double", 0.001)]:
                self.assertAlmostEqual(
                    float(r[col]),
                    (values[etf] - fee * (1 + p[sell][1] / p[buy][0])) / (1 + fee),
                )

    def test_placebo(self):
        m = {
            (r["rule"], r["period"], r["delay"]): r
            for r in self.rows
            if r["offset"] == "5"
        }
        plan = sorted(self.days + ["2012-10-29", "2012-10-30"])
        ix = {d: i for i, d in enumerate(plan)}
        for r in self.rows:
            if r["offset"] != "0":
                continue
            v = m[r["rule"], r["period"], r["delay"]]
            self.assertEqual(ix[r["entry"]] - ix[v["entry"]], 5)
            self.assertEqual(ix[r["due"]] - ix[v["due"]], 5)
            self.assertEqual(r["C"], v["gross"])
            self.assertEqual(r["C_net"], v["net"])

    def test_books(self):
        for k in RULES:
            for label, account in self.books[k].items():
                cap = 1e5
                path = np.full(len(self.days), cap)
                fee = 0.001 if label == "double" else 0.0005
                cursor = 0
                records = [
                    r
                    for r in self.rows
                    if r["rule"] == k
                    and r["offset"] == "0"
                    and r["exit"]
                    and int(r["delay"]) == int(label == "late")
                ]
                for r, o in zip(records, account["orders"], strict=True):
                    a, b = self.pos[r["entry"]], self.pos[r["exit"]]
                    self.assertGreaterEqual(a, cursor)
                    path[cursor:a] = cap
                    sym = r["choice"]
                    prices = self.quotes[sym]
                    pay = prices[r["entry"]][0] * (1 + fee)
                    n = int(cap / pay)
                    self.assertEqual(o["qty"], n)
                    cap -= pay * n
                    for t in range(a, b + 1):
                        d = self.days[t]
                        if t > a:
                            cap += n * self.div[sym].get(d, 0)
                        path[t] = cap + n * prices[d][1]
                    cap = path[b] - n * prices[r["exit"]][1] * fee
                    path[b] = cap
                    cursor = b + 1
                path[cursor:] = cap
                np.testing.assert_allclose(
                    path, [x[-1] for x in account["path"]], rtol=0, atol=1e-6
                )
                self.assertAlmostEqual(
                    (path / np.maximum.accumulate(path) - 1).min(),
                    self.res[k][label + "_book"]["dd"],
                )

    def test_statistics(self):
        for k in RULES:
            z = [
                r
                for r in self.rows
                if r["rule"] == k and r["offset"] == r["delay"] == "0"
            ]
            for field in "ABC":
                v = np.array([float(r["net"]) - float(r[field]) for r in z])
                w = v - v.mean()
                length = 7 if k[0] == "M" else 3
                var = w @ w + 2 * sum(
                    (1 - j / length) * (w[j:] @ w[:-j]) for j in range(1, length)
                )
                self.assertAlmostEqual(v.sum() / np.sqrt(var), self.res[k][field]["t"])
                self.assertAlmostEqual(v.mean(), self.res[k][field]["diff"])

    def test_attribution(self):
        data = json.loads((HERE / "explain.json").read_text())
        for k in RULES:
            z = [
                r
                for r in self.rows
                if r["rule"] == k and r["offset"] == r["delay"] == "0" and r["exit"]
            ]
            gross = np.array([float(r["gross"]) - float(r["A"]) for r in z])
            self.assertAlmostEqual(gross.mean(), data[k]["tilt"] + data[k]["timing"])


if __name__ == "__main__":
    unittest.main()
