"""Offline cross-check using the issuer downloads, exact arithmetic and original prices."""
import base64
import json
import unittest
from decimal import Decimal as D
from hashlib import sha256
from statistics import mean
from xml.etree import ElementTree as ET

import audit403 as study
from originals403 import OUTPUT


class Checks(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.pcf = study.read(study.PCF)["records"]
        cls.rows = study.read(study.HERE / "audit.json.gz")
        cls.results = json.loads((study.HERE / "results.json").read_text())

    def test_issuer_downloads(self):
        originals = study.read(OUTPUT)
        self.assertEqual(len(originals), 6)
        for d, source in originals.items():
            raw = base64.b64decode(source["encoded"])
            self.assertEqual(source["sha256"], sha256(raw).hexdigest())
            if raw.startswith(b"<?xml"):
                root = ET.fromstring(raw)
                actual = [root.findtext(t) for t in ("FundInstrumentID", "CreationRedemptionUnit",
                          "TradingDay", "PreTradingDay", "NAVperCU", "NAV")]
            else:
                fields = raw.splitlines()[1].split(b"|")
                actual = [fields[k].strip().decode("ascii") for k in [4, 11, 12, 13, 14, 15]]
            proof = study.parse(d, self.pcf[d])
            self.assertEqual(source["form"]["fileName"], proof["file"])
            self.assertEqual(actual[:4], ["513520", str(proof["units"]), d.replace("-", ""),
                                          proof["asof"].replace("-", "")])
            self.assertEqual(list(map(D, actual[4:])), [D(proof["basket"]), D(proof["nav"])])

    def test_reject_bad_document(self):
        d = "2023-05-08"
        self.assertIsNone(study.parse("2023-05-09", self.pcf[d]))
        self.assertIsNone(study.parse(d, {"error": "missing"}))
        altered = json.loads(json.dumps(self.pcf[d]))
        altered["response"]["data"]["fileName"] = ""
        self.assertIsNone(study.parse(d, altered))

    def test_exact_threshold(self):
        self.assertTrue(study.high("1.030", "1.0000"))
        self.assertFalse(study.high("1.030", "1.0001"))
        self.assertEqual(self.results["basketMismatch"], ["2023-05-05"])
        self.assertEqual(self.results["boundary"], [])

    def test_entire_calendar(self):
        days = sorted(self.pcf)
        original = study.read(study.OLD)["513520"]
        self.assertEqual(len(original), 1082)
        self.assertEqual(len(self.rows), 1082)
        for i, (r, old) in enumerate(zip(self.rows, original)):
            for j, key, date, close in [(i, "confirmed", old["source"], old["close"]),
                                        (i+3, "stillHigh", old["date"], r["latestClose"])]:
                data = self.pcf[days[j]]["response"]["data"]
                self.assertEqual(data["firstDate"], date)
                self.assertEqual(data["secondDate"], days[j])
                nav = D(data["firstContent"][2]["value"])
                self.assertEqual(nav * 103 <= D(str(close)) * 100, r[key])
                if j == i:
                    self.assertEqual(nav, D(str(old["unit"])))
                    self.assertEqual(r[key], old["high"])
                    self.assertEqual(r["lead"], 2)
            if r["status"] == "sold":
                self.assertAlmostEqual(r["gain"], (1-r["sell"]*.999/(r["buy"]*1.001))*100)
            else:
                self.assertEqual(r["gain"], 0)
        for fresh, name in [(True,"high"), (False,"low")]:
            gains = [r["gain"] for r in self.rows if r["high"] and r["stillHigh"] == fresh]
            self.assertAlmostEqual(mean(gains), self.results["fresh"][name]["gain"])

    def test_accounts(self):
        for i, phase in enumerate(self.results["phases"]):
            for skip, name in [(False, "full"), (True, "pcf")]:
                balance = 100000.
                end = ""
                for r in self.rows[i::6]:
                    if r["date"] < end or r["status"] == "cash":
                        continue
                    end = r["exit"]
                    if skip and r["confirmed"]:
                        continue
                    limit = float(r["latestClose"])*110
                    lots = int(min(balance/1.001, balance-5)/limit)
                    cost, proceeds = lots*r["buy"]/10, lots*r["sell"]/10
                    self.assertLessEqual(cost + max(5, cost*.001), balance)
                    balance += proceeds - cost - max(5, cost*.001) - max(5, proceeds*.001)
                self.assertAlmostEqual(balance, phase[name]["endCNY"], delta=.0051)

    def test_cost_floor_and_budget(self):
        self.assertEqual(study.execute(D("115"), "1", D(1), D(1)), (D("105"), 100))
        self.assertEqual(study.execute(D("114"), "1", D(1), D(1)), (D("114"), 0))
        self.assertEqual(study.execute(D("500"), "1", D("1.11"), D(1)), (D("500"), 0))


if __name__ == "__main__":
    unittest.main()
