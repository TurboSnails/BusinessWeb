import gzip
import json
import unittest
from decimal import Decimal
from statistics import mean

from audit312 import ROOT, agreed, audit, leg, panel, read, window


class TestNav(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.r, cls.controls = audit()
        cls.rows = cls.r["rows"]
        cls.pair, _ = panel()

    def test_sources(self):
        for feeds, book in zip(read("nav")["nav"].values(), self.pair, strict=True):
            self.assertEqual(len(book), 754)
            for d in book:
                self.assertEqual(Decimal(feeds["ths"][d]), Decimal(feeds["sina"][d]))
                self.assertEqual(len(feeds["ths"][d].split(".")[1]), 4)
            self.assertNotIn("2018-03-31", book)
        feeds = {"t": {"a": "1"}, "s": {"a": "2"}}
        with self.assertRaises(AssertionError):
            agreed(feeds, "a")
        self.assertEqual(agreed({**feeds, "e": {"a": "1.000"}}, "a"), 1)

    def test_dividend(self):
        q = {
            k: {"price": 10, "nav": 10, "index": 10, "cash": v}
            for k, v in enumerate([1, 0, 2])
        }
        self.assertAlmostEqual(leg(q, [0, 1, 2])["nav"], 0.2)
        event = self.rows[3]
        self.assertGreater(self.pair[0][event["days"][0]]["cash"], 0)
        self.assertEqual(event["base"]["div"], 0)

    def test_cost(self):
        q = {k: {"price": 10, "nav": 10, "index": 10, "cash": 0} for k in range(7)}
        m = {k: r.copy() for k, r in q.items()}
        m[6]["cash"] = 1
        fields, _ = window([q, m], list(range(7)))
        self.assertAlmostEqual(
            fields["net"], 0.999 * (10 * 0.999 + 1) / 10 / 1.001**2 - 1
        )

    def test_decomposition(self):
        for r in self.rows:
            e = r["event"]
            self.assertLess(e["low"], e["nav"])
            self.assertGreater(e["high"], e["nav"])
            for side, key, sign in [
                ("mid", "midEffect", 1),
                ("base", "baseEffect", -1),
            ]:
                l = r[side]
                self.assertEqual(l["div"], 0)
                self.assertAlmostEqual(
                    sign * e[key],
                    (1 + l["nav"])
                    * (l["premiumOut"] - l["premiumIn"])
                    / (1 + l["premiumIn"]),
                )
            self.assertAlmostEqual(
                e["net"], e["index"] + e["tracking"] + e["effect"] + e["cost"]
            )
            self.assertAlmostEqual(e["without"], e["nav"] + e["cost"])
            self.assertAlmostEqual(sum(p["nav"] for p in r["phase"]), e["nav"])

    def test_alternate_index(self):
        import csv
        import math

        with (ROOT.parent / "short-term-cny-calendar-2026-12-26/daily.csv").open() as f:
            tr = {
                v["day"]: float(v["y"]) for v in csv.DictReader(f) if v["key"] == "mid"
            }
        for r in self.rows:
            self.assertAlmostEqual(
                sum(tr[d] for d in r["days"][1:]),
                100 * math.log((1 + r["mid"]["index"]) / (1 + r["base"]["index"])),
                places=6,
            )

    def test_controls(self):
        self.assertEqual(len(self.controls), 507)
        for r in self.rows:
            s = [c for c in self.controls if int(c["start"][:4]) == r["year"]]
            self.assertTrue(
                all(c["end"] < r["days"][0] or c["start"] > r["days"][-1] for c in s)
            )
            self.assertAlmostEqual(mean(x["net"] for x in s), r["control"]["net"])
            self.assertAlmostEqual(mean(x["nav"] for x in s), r["control"]["nav"])

    def test_minute(self):
        self.assertIsNone(self.rows[0]["minute"])
        self.assertEqual(len(self.rows), 13)
        for r, m in zip(self.rows[1:], read("minutes")["annual"]["main"], strict=True):
            a = r["minute"]
            self.assertAlmostEqual(a["nav"] + a["effect"], m["parts"]["style"])
            self.assertAlmostEqual(
                a["without"] + a["effect"], (m["active"] - m["passive"]) / m["capital"]
            )
            self.assertAlmostEqual(
                a["net"] - a["sync"],
                a["unfilled"]
                + a["flat"]
                + a["timing"]
                + a["tail"]
                + a["cost"]
                - r["event"]["cost"],
            )

    def test_snapshot(self):
        self.assertEqual(json.loads((ROOT / "results.json").read_text()), self.r)
        self.assertEqual(
            json.loads(gzip.decompress((ROOT / "controls.json.gz").read_bytes())),
            self.controls,
        )
        self.assertEqual(self.r["stats"]["minute"]["net"]["positive"], 7)
        self.assertEqual(self.r["stats"]["event"]["without"]["positive"], 11)


if __name__ == "__main__":
    unittest.main()
