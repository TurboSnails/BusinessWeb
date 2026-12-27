import json
import unittest
from statistics import mean

from audit307 import label
from run307 import CAL, ROOT, RULES, account, invest, read, state


class TestStudy(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.events = read("events")
        cls.stats = json.loads((ROOT / "results.json").read_text())

    def test_slopes(self):
        for a, b, v, expect in [
            (2, 3, 1, {"S", "Sagree"}),
            (2, 1, 1, {"V", "Voppose"}),
            (2, 3, 2, {"S"}),
            (1, 1, 3, set()),
        ]:
            self.assertEqual(state({"f1": a, "f2": b, "spot": v}), expect)

    def test_expiration(self):
        d = {r["date"]: r for r in read("curve")}
        self.assertEqual(len(d), 3246)
        self.assertEqual(d["2024-06-17"]["front"], "2024-06-18")
        self.assertEqual(d["2024-06-18"]["front"], "2024-07-17")
        self.assertTrue(all(s < r["front"] < r["next"] for s, r in d.items()))

    def test_no_crossing(self):
        for row in self.events["S"] + self.events["V"]:
            i = row["i"]
            self.assertEqual(label(CAL[i]), label(CAL[i + 6]))
            for key in ("match", "past"):
                js = row[key]
                for j in js:
                    self.assertEqual(label(CAL[j]), label(CAL[i]))
                    self.assertLessEqual(abs(j - i), 252)
                    self.assertGreaterEqual(abs(j - i), 6)
                    self.assertTrue(all(abs(j - s) >= 6 for s in js if s != j))
                    if key == "past":
                        self.assertLess(j, i)

    def test_account(self):
        x = account([{"i": i} for i in [0, 1, 4, 5]], ([10] * 11, [11] * 11))
        self.assertEqual(x["n"], 2)
        self.assertAlmostEqual(1 + x["gain"], (1 + 0.1 * invest(10, 11)) ** 2)
        self.assertLess(invest(1, 1), 0)

    def test_vintage(self):
        init = json.loads((ROOT / "early.json").read_text())
        self.assertEqual(init, {k: r["early"] for k, r in self.stats.items()})
        self.assertTrue(
            all(
                r["segment"] == "old"
                for r in self.events["S"]
                if r["signal"] < "2018-02-28"
            )
        )

    def test_corrected(self):
        ordered = sorted(
            self.stats.values(), key=lambda r: max(r["raw"]["p"], r["relative"]["p"])
        )
        p = 0
        for j, r in enumerate(ordered):
            p = max(p, min(1, (6 - j) * max(r["raw"]["p"], r["relative"]["p"])))
            self.assertEqual(r["holm"], p)
            self.assertFalse(r["watch"])

    def test_overlap_attribution(self):
        audit = json.loads((ROOT / "audit.json").read_text())["rules"]
        for k in RULES:
            r = self.stats[k]
            a = audit[k]
            self.assertAlmostEqual(
                r["net"],
                (a["entered"] * r["trades"] + a["missed"] * (r["n"] - r["trades"]))
                / r["n"],
            )
            self.assertAlmostEqual(
                r["net"],
                mean(z["net"] for z in self.events[k] if z["segment"] != "old"),
            )

    def test_tail_display(self):
        data = json.loads(
            (ROOT / "viewer.html").read_text().split("const data=")[1].splitlines()[0]
        )
        for k, v in data.items():
            self.assertEqual(len(v["path"]), 5)
            self.assertEqual(
                v["filled"],
                CAL.index(v["date"]) - 1 in dict(read("books")[k]["orders"]),
            )
            self.assertAlmostEqual(v["path"][-1], self.stats[k]["worst"])
            self.assertEqual(v["signal"]["date"], CAL[CAL.index(v["date"]) - 1])
