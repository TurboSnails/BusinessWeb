import json
import unittest
from pathlib import Path
from statistics import mean
from tempfile import TemporaryDirectory
from unittest.mock import patch

import forward252 as f
from historical252 import ext
from score252 import MODES, aggregate, evaluate, historical, inspect


class Check(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.hist = json.loads((f.HERE / "history.json").read_text())
        cls.scores = historical()
        cls.raw = f.m.read(f.HERE / "five.json.gz")

    def test_schedule(self):
        ds = f.sessions()
        self.assertEqual(f.read(f.HERE / "dates.json"), f.schedule())
        for mo, r in f.schedule().items():
            if mo != "2026-12":
                i = ds.index(r["signal"])
                self.assertEqual(ds[i + 1], r["entry"])
                self.assertEqual(ds[i + 6], r["target"])
                self.assertTrue(all(d.startswith(mo) for d in ds[i : i + 6]))
            self.assertEqual(len(r["exits"]), 11)
            self.assertFalse(r["target"].startswith(mo))

    def test_clock(self):
        r = f.schedule()["2027-01"]
        for d, t, s in [
            ("2027-01-22", "14:59", "waiting"),
            ("2027-01-22", "15:00", "capture"),
            ("2027-01-25", "09:14:59", "capture"),
            ("2027-01-25", "09:15", "missed"),
        ]:
            self.assertEqual(f.state(r, f.bound(d, t)), s)

    def test_write_once(self):
        with TemporaryDirectory() as root:
            p = Path(root) / "x"
            f.write_once(p, {"a": 0})
            with self.assertRaises(FileExistsError):
                f.write_once(p, {"b": 2})
            self.assertEqual(f.read(p), {"a": 0})
            p.write_text(p.read_text().replace('"a": 0', '"a": 1'))
            with self.assertRaises(ValueError):
                f.read(p)

    def test_never_backfill(self):
        row = f.schedule()["2027-01"]
        with (
            TemporaryDirectory() as root,
            patch.object(f, "capture") as fetch,
            patch.object(f, "now", return_value=f.bound(row["entry"], "09:15")),
        ):
            p = Path(root) / "x"
            self.assertEqual(f.ensure(row, p)["status"], "missed")
            fetch.assert_not_called()
            with patch.object(f, "now", return_value=f.bound(row["signal"], "19:30")):
                self.assertEqual(f.ensure(row, p)["status"], "missed")
                fetch.assert_not_called()

    def test_deadline(self):
        r = f.schedule()["2027-01"]
        with (
            TemporaryDirectory() as root,
            patch.object(f, "capture", return_value={"status": "empty"}),
            patch.object(
                f,
                "now",
                side_effect=[
                    f.bound(r["entry"], "09:14:59"),
                    f.bound(r["entry"], "09:15"),
                ],
            ),
        ):
            p = Path(root) / "x"
            with self.assertRaises(TimeoutError):
                f.ensure(r, p)
            self.assertFalse(p.exists())

    def test_archive_rehearsal(self):
        ds, info, q, em, *_ = ext.prep(ext.read())
        for mo in ["2026-10", "2026-11", "2026-12"]:
            h = self.hist[mo]
            d = h["signal"]
            calendar = ds[ds.index(d) - 50 : ds.index(d) + 1]
            meta = {
                k: v
                for k, v in info.items()
                if v["listed"] <= d
                and (
                    v["listed"][:7] == mo
                    or (
                        v["listed"] <= calendar[0]
                        and (
                            f.date.fromisoformat(d) - f.date.fromisoformat(v["issue"])
                        ).days
                        <= 270
                    )
                )
                and (not v["notice"] or v["notice"] > d)
            }
            prices = {
                k: [q[k][d], em[k][d]] if d in q[k] else {"suspension": f.HALT[k][d]}
                for k in meta
            }
            slate = f.shortlist(h, calendar, meta, prices)
            self.assertEqual(slate["pairs"], h["pairs"])
            self.assertEqual(
                slate["limits"],
                {k: r["open"]["cap"] for k, r in self.scores[mo]["records"].items()},
            )

    def test_future_settlement_path(self):
        for mo, h in self.hist.items():
            if mo == "2026-12":
                continue
            row = h | {"exits": [h["target"]]}
            for k, quotes in h["daily"].items():
                payload = {
                    "schedule": row,
                    "status": "frozen",
                    "prices": {k: [quotes[h["signal"]]]},
                }
                result = f.close_one(
                    payload, k, {"bars": self.raw[k]["days"], "daily": quotes}
                )
                for mode in MODES:
                    self.assertEqual(result[mode], self.scores[mo]["records"][k][mode])

    def test_halt_and_delay(self):
        self.assertEqual(inspect("123261", "2026-07-27", [], None)["check"], "halt")
        self.assertEqual(inspect("123267", "2026-07-27", [], None)["check"], "missing")
        t = evaluate(
            100,
            "open",
            {"check": "ok", "open": 105},
            [
                ("d", 100, {"check": "ok", "open": 80}),
                ("e", 100, {"check": "ok", "open": 90}),
            ],
        )
        self.assertEqual(t["end"], "e")
        self.assertAlmostEqual(t["net"], 90 * 0.9985 / (105 * 1.0015) - 1)
        unknown = evaluate(
            100,
            "open",
            {"check": "ok", "open": 105},
            [("d", 100, {"check": "missing"})],
        )
        self.assertNotIn("net", unknown)
        self.assertEqual(
            evaluate(100, "open", {"check": "ok", "open": 105.001}, [])["status"],
            "limit",
        )

    def test_carry(self):
        a = f.read(f.HERE / "carry.json")
        self.assertEqual(a, f.carried())
        self.assertNotIn("summary", self.scores["2026-12"])
        for k, t in a["entries"].items():
            raw = {
                "bars": {"2027-01-04": self.raw[k]["days"]["2026-12-25"]},
                "daily": {"2027-01-04": self.hist["2026-12"]["daily"][k]["2026-12-25"]},
            }
            z = f.close_one(a, k, raw)
            for mode in MODES:
                self.assertAlmostEqual(z[mode]["gross"], 0.0)
                self.assertEqual(t[mode]["status"], "pending")

    def test_independent_means(self):
        a = aggregate(self.scores)
        for mode in MODES:
            monthly = []
            for mo, h in self.hist.items():
                if mo == "2026-12":
                    continue
                table = self.scores[mo]["records"]
                vals = []
                for k, peers in h["pairs"].items():
                    r = table[k][mode]
                    y = (
                        (r["sell"] * 0.9985 - r["buy"] * 1.0015) / (r["buy"] * 1.0015)
                        if "buy" in r
                        else 0
                    )
                    vals.append(y - sum(table[c][mode]["gross"] for c in peers) / 3)
                monthly.append(mean(vals))
            self.assertAlmostEqual(a[mode]["diff"], mean(monthly))

    def test_recurring_days(self):
        from datetime import datetime

        from dateutil.rrule import rrulestr

        dates = [
            t.date().isoformat()
            for t in rrulestr(
                "FREQ=MONTHLY;BYDAY=MO,TU,WE,TH,FR;BYSETPOS=6,-6;COUNT=23",
                dtstart=datetime(2027, 1, 8, 15),
            )
        ]
        self.assertEqual(
            dates[1::2],
            [r["signal"] for mo, r in f.schedule().items() if mo.startswith("2027")],
        )
        for d, row in zip(dates[::2], f.schedule().values(), strict=True):
            self.assertTrue(row["target"] <= d <= row["exits"][-1])

    def test_end_to_end_settle(self):
        for mo in ["2026-10", "2026-11"]:
            h = self.hist[mo]
            row = {
                "signal": h["signal"],
                "entry": h["entry"],
                "target": h["target"],
                "exits": [h["target"]],
            }
            payload = {
                "status": "frozen",
                "schedule": row,
                "info": {k: {"size": v} for k, v in h["size"].items()},
                "prices": {k: [q[h["signal"]]] for k, q in h["daily"].items()},
                "orders": {"pairs": h["pairs"]},
            }

            def quote(k, *_, h=h):
                return {"daily": h["daily"][k], "bars": self.raw[k]["days"]}

            with patch.object(f, "observations", side_effect=quote):
                out = f.settle(payload, row["target"])
            self.assertEqual(out["source_hash"], f.digest(payload))
            self.assertEqual(out["summary"], self.scores[mo]["summary"])

    def test_calendar_roundtrip(self):
        row = f.schedule()["2027-01"]
        with (
            TemporaryDirectory() as root,
            patch.object(f, "now", return_value=f.bound(row["signal"], "19:00")),
        ):
            path = Path(root) / "frozen.json"
            cal = [
                (f.date.fromisoformat(row["signal"]) - f.timedelta(days=i)).isoformat()
                for i in range(50, -1, -1)
            ]
            info = {
                str(k): {
                    "listed": row["signal"] if k == 113999 else cal[0],
                    "notice": None,
                    "issue": cal[0],
                    "size": 5,
                }
                for k in [113999, 113998, 113997, 113996]
            }
            prices = {k: [[100, 100, 30], [100, 95]] for k in info}
            x = {
                "status": "frozen",
                "info": info,
                "orders": f.shortlist(row, cal, info, prices),
                "calendar": cal,
                "prices": prices,
            }
            with patch.object(f, "capture", return_value=x) as fetch:
                t = f.ensure(row, path)
                self.assertEqual(f.ensure(row, path), t)
                fetch.assert_called_once()
                self.assertEqual(
                    t["orders"]["pairs"]["113999"], ["113996", "113997", "113998"]
                )
