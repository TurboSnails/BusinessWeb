import unittest
from fractions import Fraction

from audit276 import ledger, lots
from source276 import doc_fields
from study276 import account, prepare, signal, simulate


def panel():
    dates = [str(i) for i in range(50)]
    return {
        "days": dates,
        "tape": {
            "508000": {d: [4000, 4000, 4000, 4000, 1000000, 4000000] for d in dates}
        },
        "divs": {"508000": {}},
    }


def example_order(data):
    ds, book = prepare(data)
    r = simulate(book["508000"], 24)
    w = [
        {
            "t": 24,
            "all": [
                {"key": "DL", "code": "508000", "base": r, "amount": 4e6, "volume": 1e6}
            ],
        }
    ]
    return ds, book, w


class Check(unittest.TestCase):
    def test_ex_dates(self):
        z = doc_fields(
            "分红方案(单位：元/10份基金份额)0.1450 权益登记日2023年1月5日除息日(场外)2023年1月5日(场内)2023年1月6日现金红利发放日2023年1月9日"
        )
        self.assertEqual(z, ("2023-01-05", "2023-01-06", "0.1450"))

    def test_signal(self):
        d = panel()
        d["divs"]["508000"]["23"] = 8000
        d["tape"]["508000"]["24"][3] = 3920
        q = prepare(d)[1]["508000"]
        self.assertEqual(signal(q, 24)[:2], (Fraction(1), "H"))
        q[23]["v"] -= 1
        self.assertEqual(signal(q, 24)[1], "L")
        q[0]["v"] = 0
        self.assertIsNone(signal(q, 24))

    def test_eligibility(self):
        q = prepare(panel())[1]["508000"]
        for r in q:
            r["a"] = 3000000
        self.assertIsNotNone(signal(q, 24))
        for r in q:
            r["a"] -= 1
        self.assertIsNone(signal(q, 24))

    def test_dividend(self):
        d = panel()
        d["divs"]["508000"] = {"25": 10000, "26": 2000, "29": 3000, "30": 1000}
        ds, b, w = example_order(d)
        x = w[0]["all"][0]["base"]
        self.assertEqual(x["div"], 5000)
        stats, log = account(ds, b, w, "DL")
        self.assertEqual(stats["div"], 500)
        self.assertEqual(log["path"][1][2], 0)
        self.assertAlmostEqual(stats["pnl"], 420)

    def test_miss(self):
        d = panel()
        d["tape"]["508000"]["25"][0] = 4200
        q = prepare(d)[1]["508000"]
        self.assertEqual(simulate(q, 24)["status"], "fill")
        self.assertEqual(simulate(q, 24, "tick")["status"], "miss")
        q[25]["v"] = 0
        self.assertEqual(simulate(q, 24)["net"], 0)

    def test_wait(self):
        d = panel()
        del d["tape"]["508000"]["29"]
        q = prepare(d)[1]["508000"]
        self.assertEqual(simulate(q, 24)["exit"], 30)
        for r in q[30:40]:
            r["v"] = 0
        self.assertEqual(simulate(q, 24)["status"], "loss")
        self.assertEqual(simulate(q, 24)["net"], -10000)

    def test_qty(self):
        self.assertEqual(lots(9999), 0)
        self.assertEqual(lots(10000), 100)
        self.assertEqual(lots(123456), 1200)

    def test_split(self):
        d = panel()
        d["tape"]["508000"]["25"][4] = 500000
        d["tape"]["508000"]["29"][4] = 100000
        d["divs"]["508000"] = {"30": 10000}
        _, _, w = example_order(d)
        s, b = ledger(d, w, "DL", True)
        self.assertEqual((s["smaller"], s["deferred"], s["unresolved"]), (1, 1, 0))
        self.assertEqual(b["log"][0]["div"], 400 * 10**6)
        self.assertEqual(s["net"], 360)

    def test_final_loss(self):
        d = panel()
        for i in range(29, 40):
            d["tape"]["508000"][str(i)][4] = 4200
        _, _, w = example_order(d)
        s, _ = ledger(d, w, "DL", True)
        self.assertEqual(s["residual"], 40000)
        self.assertEqual(s["unresolved"], 10000)


if __name__ == "__main__":
    unittest.main()
