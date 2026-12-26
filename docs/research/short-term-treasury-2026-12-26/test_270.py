import unittest
from types import SimpleNamespace as Bar

import check270
import study270 as s


class TestTreasury(unittest.TestCase):
    def test_tie(self):
        self.assertEqual(
            s.leading({"T2009": Bar(vol=1010), "T2006": Bar(vol=1010)}), "T2006"
        )

    def test_threshold(self):
        closes = list(range(10000, 10044, 2))
        self.assertIsNone(s.shock(closes))
        closes[-1] += 1
        self.assertEqual(s.shock(closes), 1.5)
        closes[-1] -= 6
        self.assertEqual(s.shock(closes), -1.5)
        self.assertIsNone(s.shock([100] * 21 + [104]))

    def test_open_boundary(self):
        for c, gap in {"TS": 400, "TF": 960, "T": 1600, "TL": 2800}.items():
            for sign in [-1, 1]:
                a = Bar(open=100000 + gap * sign, prev=100000, vol=1)
                self.assertTrue(s.bad(c, a))
                a.open -= sign
                self.assertFalse(s.bad(c, a))

    def test_fees(self):
        self.assertEqual(s.fee("TS", "20231106"), 106)
        self.assertEqual(s.fee("TS", "20231107"), 46)
        self.assertEqual(s.fee("TL", "20231107"), 106)
        self.assertEqual(s.fee("T", "20231107"), 56)

    def test_outcomes(self):
        days = [
            Bar(date=f"2023110{i}", prev=100000, vol=10000, open=100000 + i * 10)
            for i in range(4, 10)
        ]
        out = s.outcome("TS", -1, days)
        self.assertEqual(out["gross"], -600)
        self.assertEqual(out["net"], -752)
        self.assertEqual(out["double"], -904)
        days[4].open += 500
        self.assertEqual(s.outcome("TS", 1, days)["status"], "unverified")
        days[1].vol = 0
        self.assertEqual(s.outcome("TS", 1, days)["net"], 0)

    def test_book(self):
        days = [str(i) for i in range(9)]
        book = {d: {"T2403": Bar(settle=100000)} for d in days}
        events = [
            {
                "idx": i,
                "date": days[i],
                "open": 100000,
                "entry": days[i + 1],
                "exit": days[i + 4],
                "code": "T2403",
                "net": -112,
                "status": "ok",
                "side": 1,
            }
            for i in [0, 1, 2, 3]
        ]
        account = s.account(events, book, days + [""] * 20, "T")
        self.assertEqual(
            [e["book"] for e in events], ["traded", "busy", "busy", "traded"]
        )
        self.assertEqual(account["profit"], -224)
        self.assertEqual(account["maxMargin"], 200000)

    def test_attribution(self):
        rows = [
            {"book": "traded", "date": "a", "exit": "d", "net": -100, "side": 1},
            {"book": "busy", "date": "b", "entry": "c", "net": 300, "side": -1},
        ]
        a = check270.attribute(rows)
        self.assertEqual((a["total"], a["realized"], a["reversePnl"]), (200, -100, 300))

    def test_source_integrity(self):
        f = s.load()
        self.assertEqual((len(f), f.date.nunique()), (24540, 2649))
        missing = f[f.vol.gt(0) & f.open.eq(0)]
        self.assertEqual(len(missing), 8)
        self.assertTrue((missing.code.str[-4:] == missing.date.str[2:6]).all())

    def test_replay(self):
        out = check270.verify()
        self.assertEqual(len(out), 8)
        for a in out.values():
            self.assertEqual(a["total"], a["realized"] + a["samePnl"] + a["reversePnl"])

    def test_sign_weights(self):
        months = [f"20{i:04d}" for i in range(30)]
        case = [
            {"date": m, "sign": 1 if i < 20 else -1, "net": i}
            for i, m in enumerate(months)
        ]
        peer = [
            {"date": m, "sign": 1 if i < 15 else -1, "gross": -30 if i < 15 else 60}
            for i, m in enumerate(months)
        ]
        r = s.compare(case, peer, months)
        self.assertAlmostEqual(r["control"], 0)
        self.assertAlmostEqual(r["diff"], 14.5)


if __name__ == "__main__":
    unittest.main()
