import json
import unittest

import pandas as pd
from report387 import generate
from study387 import HERE, TESTS, base, digest, flag, group, paired


def read(n):
    return pd.read_csv(HERE / (n + ".csv.gz"), dtype={"code": str, "peer": str})


class Checks(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.e = read("events")
        cls.r = json.loads((HERE / "results.json").read_text())

    def test_boundaries(self):
        for lag in [0, 6, 7, 90, 91]:
            dt = pd.to_datetime(["2020-01-01", "2020-01-01"]) + pd.to_timedelta(
                [0, lag], unit="D"
            )
            raw = pd.DataFrame(
                {
                    "code": ["000001"] * 2,
                    "fund": [9, 9],
                    "ann_date": dt,
                    "survey_start": dt,
                    "end": dt,
                }
            )
            self.assertEqual(flag(raw).repeat.sum(), int(7 <= lag <= 90))
            for k in ("code", "fund"):
                other = raw.copy()
                other.loc[1, k] = "000002" if k == "code" else 1
                self.assertFalse(flag(other).repeat.any())

    def test_merge(self):
        days = pd.bdate_range("2020-01-01", "2020-05-01")
        dt = pd.to_datetime(["2020-01-01", "2020-01-18", "2020-01-19", "2020-01-20"])
        raw = pd.DataFrame(
            {
                "code": ["000001"] * 4,
                "fund": [3, 3, 3, 4],
                "ann_date": dt,
                "survey_start": dt,
                "end": dt,
                "revised": False,
                "partial": False,
            }
        )
        g = group(flag(raw), days)
        self.assertEqual(g.funds.tolist(), [1, 2])
        self.assertEqual(g.revisits.tolist(), [0, 1])
        self.assertEqual(g.iloc[-1].date, dt[-1])

    def test_exclude_mixed(self):
        from source387 import clean

        dt = pd.Timestamp("2020-01-02")
        a = pd.DataFrame(
            {
                "way": [
                    "现场参观",
                    "电话会议,现场参观",
                    "业绩说明会,特定对象调研",
                    "实地调研",
                    "现场调研",
                    "特定对象调研",
                ],
                "org_name": ["基金甲"] * 4 + ["--", "  基金甲 "],
                "code": "000001",
                "survey_start": dt,
                "survey_end": dt,
                "ann_date": dt,
                "update_time": dt,
                "fetch_mode": "full",
            }
        )
        a.loc[3, "survey_end"] = dt + pd.offsets.Day(2)
        self.assertEqual(len(clean(a)), 1)

    def test_chronology(self):
        e = self.e
        self.assertTrue(
            e.id.is_unique
            and (e.survey_start <= e.date).all()
            and (e.date <= e.day).all()
            and (e.buy > e.day).all()
        )
        self.assertTrue((e.date < "2023-08-01").all() and self.r["last"] < "2023-11-01")
        self.assertEqual(digest(), self.r["hash"])

    def test_flags(self):
        e = self.e
        self.assertTrue((e.R ^ e.N).all())
        self.assertTrue((e.S == (e.R & (e.relative > 0))).all())
        self.assertTrue((e.G == (e.revisits >= 3)).all())
        self.assertTrue((e.RV == (e.R & e.prior_valid & e.priorV)).all())
        self.assertTrue((e.NV == (e.N & e.prior_valid & e.priorV)).all())

    def test_neighbours(self):
        z = read("selection")
        peers = read("peers").merge(self.e[["id", "day"]], validate="many_to_one")
        self.assertFalse(set(zip(z.day, z.code)) & set(zip(peers.day, peers.peer)))

    def test_paired(self):
        e = self.e.copy()
        e["day"] = pd.to_datetime(e.day)
        out = paired(e)
        for name, observations in out.items():
            for k, v in observations.items():
                for field, n in v.items():
                    self.assertAlmostEqual(n, self.r["paired"][name][k][field])
        both = e.dropna(subset=base.REFS).groupby("day").R.nunique()
        self.assertEqual(int(both.eq(2).sum()), out["repeat"]["all"]["days"])

    def test_statistics(self):
        display = json.loads((HERE / "display.json").read_text())
        self.assertEqual(list(self.r["tests"]), TESTS)
        for k, r in self.r["tests"].items():
            g = self.e[self.e[k]].dropna(subset=base.REFS)
            self.assertEqual(len(g), r["matched"])
            self.assertGreaterEqual(r["holm"], r["p"])
            self.assertAlmostEqual(g.groupby("day").net.mean().mean(), r["net"])
            self.assertAlmostEqual(r["net"], display[k]["stats"]["全部"]["net"])
            self.assertFalse(r["watch"])

    def test_publication(self):
        self.assertEqual(generate(), (HERE / "RESULTS.md").read_text())
        self.assertIn(
            (HERE / "display.json").read_text().strip(),
            (HERE / "viewer.html").read_text(),
        )


if __name__ == "__main__":
    unittest.main()
