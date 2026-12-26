"""Unit cases with artificial prices plus end-to-end cross checks once frozen."""

import math
import unittest

import numpy as np
import pandas as pd

from classify248 import classify, identify, normalize
from run248 import DATES, adjust, book, infer, trade
from select248 import DS, HERE, RULES, groups, load, windows

# isort: split
from events209 import IX, read


class Rules(unittest.TestCase):
    def test_subject(self):
        t = "上调公司主体信用等级为AA+，评级展望为稳定；同时维持“示例转债”的债项信用等级为AA。"
        self.assertEqual(classify(normalize(t))[0], "N")
        self.assertEqual(classify("下调公司主体信用等级为AA,展望维持稳定。")[0], "")
        self.assertEqual(classify("示例转债信用等级为AA。")[0], "")
        self.assertEqual(classify("评级展望维持负面;示例转债信用等级为A+。")[0], "")

    def test_bond(self):
        self.assertEqual(
            classify(normalize("示例转债信用评级由ＡＡ－调整为Ａ＋。"))[:3],
            ("D", "AA-", "A+"),
        )
        self.assertEqual(classify("本次债项评级结果由AA上调为AA+。")[0], "U")
        self.assertEqual(
            classify("前次债项评级:AA+;本次债项评级:AA。")[:3], ("D", "AA+", "AA")
        )
        self.assertEqual(classify("前次债项评级:AA;本次维持债项评级:AA-。")[0], "")
        self.assertEqual(classify("本次下调示例转债债项信用等级为BBB-。")[0], "D")

    def test_identify(self):
        issuer = {
            "110001": ("一转债", "2018-01-02"),
            "110002": ("一转债", "2025-01-02"),
        }
        r = {"title": "一转债", "day": "2024-01-01"}
        self.assertEqual(identify(r, issuer, "110001"), ("110001", "code"))
        self.assertEqual(identify(r, issuer, "110002")[1], "prelisting")
        self.assertEqual(identify(r, issuer, "110001、110002")[1], "multiple")
        self.assertEqual(identify(r, issuer, "一转债")[1], "multiple")

    def test_group(self):
        self.assertEqual(groups("N", 100, -0.1, 0), "NLW")
        self.assertEqual(groups("N", 100.001, 0, 0), "N")
        self.assertEqual(groups("D", 90, -0.2, 0), "D")

    def test_cooldown(self):
        rows = [
            {"code": k, "entry": DS[d], "stamp": "", "id": str(i), "kind": kind}
            for i, (k, d, kind) in enumerate(
                [
                    ("x", 100, "N"),
                    ("x", 120, "D"),
                    ("x", 121, "D"),
                    ("y", 100, "N"),
                    ("y", 100, "U"),
                    ("z", 100, ""),
                ]
            )
        ]
        block = windows(rows)
        self.assertEqual(block[DS[100]], set("xyz"))
        self.assertEqual(
            [r["status"] for r in rows],
            ["pending", "repeat", "pending", "conflict", "conflict", "unclear"],
        )

    def test_trade(self):
        i = IX["2024-04-01"]
        q = {DS[j]: (100, 100, 1) for j in range(i - 1, i + 17)}
        q[DS[i]] = (105.001, 99, 1)
        self.assertEqual(trade(q, i, 5)["net"], 0)
        q[DS[i + 1]] = (105, 100, 1)
        q[DS[i + 6]] = (80, 81, 1)
        self.assertEqual(trade(q, i, 5, 1)["delay"], 1)
        self.assertEqual(trade(q, i, 5, 1)["buy"], 105)
        self.assertEqual(
            trade({d: v for d, v in q.items() if d < DS[i + 6]}, i, 5, 1)["net"], -1
        )

    def test_slots(self):
        i = IX["2024-04-01"]
        q = {DS[j]: (100, 100, 1) for j in range(i - 1, i + 18)}

        def row(j, d):
            k = str(j)
            return {"id": k, "code": k, "size": 100 - j, "primary": {k: trade(q, d, 5)}}

        r = book([row(j, i) for j in range(11)] + [row(12, i + 5), row(13, i + 6)])
        self.assertEqual(r["missed"], [["10", "cash"], ["12", "cash"]])
        self.assertEqual(len(r["orders"]), 11)

    def test_infer(self):
        x = pd.Series(np.cos(np.arange(50)) + 0.01, index=DATES[250:750:10])
        v = (x - x.mean()).reindex(DATES, fill_value=0).to_numpy()
        s = v @ v + 2 * sum((1 - j / 21) * (v[j:] @ v[:-j]) for j in range(1, 21))
        self.assertAlmostEqual(infer(x)["t"], x.sum() / math.sqrt(s))
        self.assertEqual(infer(x[:19])["p"], 1)
        self.assertEqual(infer(x), infer(x))

    def test_holm(self):
        r = {k: {"p": p} for k, p in enumerate([0.1, 0.02, 0.02, 0.12, 1.0])}
        adjust(r)
        np.testing.assert_allclose(
            [x["holm"] for x in r.values()], [0.3, 0.1, 0.1, 0.3, 1.0]
        )


@unittest.skipUnless((HERE / "results.json").exists(), "requires frozen historical run")
class Verify(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.out = read(HERE / "results.json")
        cls.orders = read(HERE / "orders.json.gz")
        cls.books = read(HERE / "accounts.json.gz")

    def test_inputs(self):
        rows = load("selection.csv")
        self.assertEqual(len(rows), 1632)
        seen = {}
        excluded = {}
        for r in rows:
            self.assertLess(r["day"], r["entry"])
            self.assertLessEqual(r["prev"], r["day"])
            excluded.setdefault(r["entry"], set()).add(r["code"])
        for r in sorted(rows, key=lambda p: p["entry"]):
            if r["status"] != "ok":
                continue
            k = r["code"]
            i = IX[r["entry"]]
            self.assertGreater(i - seen.get(k, -100), 20)
            seen[k] = i
            for g in "AB":
                pool = r[g].split()
                self.assertEqual(len(set(pool)), 5)
                self.assertFalse(set(pool) & excluded[r["entry"]])
                if g == "B":
                    self.assertTrue(all(u[:2] == k[:2] for u in pool))

    def test_match(self):
        for key in RULES:
            total = {}
            for r in self.orders:
                if r["rule"] != key:
                    continue
                a = r["primary"]
                x = a[r["code"]]
                if "buy" in x:
                    net = x["sell"] * 0.9985 / (x["buy"] * 1.0015) - 1
                    self.assertGreaterEqual(IX[x["end"]] - IX[x["entry"]], 5)
                else:
                    net = 0
                self.assertAlmostEqual(net, x["net"])
                v = [net]
                for g in "AB":
                    v.append(
                        net
                        - sum(
                            (a[u]["sell"] / a[u]["buy"] - 1) if "buy" in a[u] else 0
                            for u in r[g]
                        )
                        / 5
                    )
                total.setdefault(x["entry"], []).append(v)
            t = self.out[key]
            np.testing.assert_allclose(
                np.mean([np.mean(v, axis=0) for v in total.values()], axis=0),
                [t["net"], t["A"]["diff"], t["B"]["diff"]],
                atol=1e-12,
            )

    def test_accounts(self):
        for key in RULES:
            refs = {r["id"]: r for r in self.orders if r["rule"] == key}
            for label, b in self.books[key].items():
                fee = 0.003 if label == "double" else 0.0015
                flow = np.zeros(len(DS))
                held = np.zeros(len(DS))
                for o in b["orders"]:
                    t = refs[o["id"]]["late" if label == "late" else "primary"][
                        o["code"]
                    ]
                    qty = 10 * int(1e5 / (10 * t["cap"] * (1 + fee)))
                    j, l = IX[o["entry"]], IX[o["end"]]
                    flow[j] -= qty * t["buy"] * (1 + fee)
                    flow[l] += qty * t["sell"] * (1 - fee)
                    held[j:l] += qty * np.asarray(t["marks"])
                cash = flow.cumsum() + 1e6
                self.assertGreaterEqual(min(cash), 0)
                expected = np.stack([cash, held, cash + held], axis=1)
                observed = np.array([r[1:] for r in b["daily"]])
                np.testing.assert_allclose(
                    observed, expected[-len(observed) :], rtol=0, atol=1e-6
                )
                self.assertAlmostEqual(cash[-1] - 1e6, b["summary"]["profit"], places=5)


if __name__ == "__main__":
    unittest.main()
