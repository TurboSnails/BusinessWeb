import csv
import gzip
import json
import math
import unittest
from datetime import date
from decimal import ROUND_HALF_UP, Decimal
from pathlib import Path

import limit394 as model

ROOT = Path(__file__).resolve().parent


def cents(tick, span):
    interest = Decimal(tick) * span / 365
    return int(interest.quantize(Decimal(".01"), rounding=ROUND_HALF_UP) * 100) - 100


class Audit(unittest.TestCase):
    def test_interest(self):
        for rate in (0, 5, 1650, 1985, 3095, 7000, 19995):
            for days in range(1, 14):
                self.assertEqual(model.net(rate, days), cents(rate, days))

    def test_touch_is_not_a_fill(self):
        row = model.execute(9, 3095, 3095, 3095, 1985, 3095)
        self.assertFalse(row["crossed"])
        self.assertEqual((row["diff"], row["touch"], row["idle"]), (-2737, 0, -7532))

    def test_cross_books_limit_only(self):
        row = model.execute(3, 2000, 3000, 1900, 2200, 3000)
        for key in ("diff", "touch", "cancel", "idle", "slip"):
            self.assertEqual(row[key], cents(2000, 3) - cents(1900, 3))

    def test_late_cancellation(self):
        for high, price in [(2000, 2000), (1995, 2600)]:
            row = model.execute(1, 2000, 1950, 1900, 2600, high)
            self.assertEqual(row["cancel"], cents(price, 1) - cents(1900, 1))
            self.assertEqual(row["slip"], cents(2550, 1) - cents(1900, 1))

    def test_hac_against_matrix(self):
        xs = [i % 11 - 3 for i in range(60)]
        mu = sum(xs) / len(xs)
        var = sum(
            (a - mu) * (b - mu) * max(0, 1 - abs(i - j) / 21)
            for i, a in enumerate(xs)
            for j, b in enumerate(xs)
        )
        self.assertAlmostEqual(model.hac(xs)[0], sum(xs) / math.sqrt(var))

    def test_raw_hourly_replay(self):
        with gzip.open(model.SOURCE / "bars.json.gz") as f:
            raw = json.load(f)
        with gzip.open(model.SOURCE / "panel.csv.gz", "rt") as f:
            days = {
                d["day"]: d
                for d in csv.DictReader(f)
                if d["Hdaily"] == d["Sdaily"] == "True"
            }
        with gzip.open(ROOT / "orders.csv.gz", "rt") as f:
            rows = list(csv.DictReader(f))
        self.assertEqual(len(rows), 1976)
        sums = json.loads((ROOT / "results.json").read_text())
        for m in "HS":
            src = {x[0]: x for x in raw[m + "60"]["rows"]}
            market = [r for r in rows if r["market"] == m]
            self.assertEqual(sorted(days), [r["day"] for r in market])
            for r in market:
                day = r["day"]
                duration = (
                    date.fromisoformat(days[day]["withdraw"])
                    - date.fromisoformat(days[day]["usable"])
                ).days
                am = Decimal(src[day + " 11:30:00"][2])
                noon = src[day + " 14:00:00"]
                pm = Decimal(src[day + " 16:00:00"][1])
                used = am if am < Decimal(noon[3]) else pm
                self.assertEqual(
                    int(r["diff"]),
                    cents(used * 1000, duration)
                    - cents(Decimal(noon[1]) * 1000, duration),
                )
            s = sums[m]
            self.assertEqual(sum(int(r["diff"]) for r in market), s["main"]["cents"])
            self.assertEqual(
                s["cross"]["cents"] + s["miss"]["cents"], s["main"]["cents"]
            )
            self.assertEqual(
                s["early"]["cents"] - s["fallback"]["cents"],
                61733 if m == "H" else 61329,
            )

    def test_delayed_orders_do_not_use_first_bar(self):
        with gzip.open(model.SOURCE / "bars.json.gz") as f:
            raw = json.load(f)
        with gzip.open(ROOT / "orders.csv.gz", "rt") as f:
            rows = [r for r in csv.DictReader(f) if r["delay"]]
        self.assertEqual(len(rows), 178)
        for m in "HS":
            src = {x[0]: x for x in raw[m + "5"]["rows"]}
            for r in rows:
                if r["market"] != m:
                    continue
                day = r["day"]
                highs = [
                    Decimal(x[3]) * 1000
                    for stamp, x in src.items()
                    if day + " 13:10:00" <= stamp <= day + " 14:00:00"
                ]
                initial = int(r["limit"])
                rate = (
                    initial
                    if max(highs) > initial
                    else Decimal(src[day + " 15:10:00"][1]) * 1000
                )
                span = int(r["span"])
                self.assertEqual(
                    int(r["delay"]),
                    cents(rate, span)
                    - cents(Decimal(src[day + " 13:10:00"][1]) * 1000, span),
                )


if __name__ == "__main__":
    unittest.main()
