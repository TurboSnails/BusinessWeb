import json
import unittest

import pandas as pd
from report352 import generate
from study352 import HERE, TESTS, base, dedup, digest, paired, select


def read(n):
    return pd.read_csv(HERE / (n + ".csv.gz"), dtype={"code": str, "peer": str})


class Checks(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.e = read("events")
        cls.r = json.loads((HERE / "results.json").read_text())

    def test_dates(self):
        z = read("briefings")
        for k in ["survey_start", "survey_end", "ann_date"]:
            z[k] = pd.to_datetime(z[k])
        self.assertEqual(len(select(z)), self.r["stats"]["selected"])
        z = z.head(6).reset_index(drop=True)
        z["code"] = "600001"
        z["survey_start"] = z.ann_date
        z["survey_end"] = pd.NaT
        z["way"] = "现场参观,业绩说明会"
        z.loc[0, "survey_start"] += pd.offsets.Day(1)
        z.loc[1, "survey_end"] = z.ann_date[1] + pd.offsets.Day(1)
        z.loc[2, "survey_end"] = z.ann_date[2] - pd.offsets.Day(1)
        z.loc[3, "is_source"] = 0
        z.loc[4, "way"] = "现场参观"
        self.assertEqual(list(select(z).index), [5])

    def test_dedup(self):
        z = read("selection").head(3)
        z["code"] = "000001"
        z["t"] = 42
        z["date"] = ["2021-04-11", "2021-04-10", "2021-04-10"]
        z["survey_start"] = ["2021-04-08", "2021-04-09", "2021-04-08"]
        self.assertEqual(dedup(z).id.tolist(), [z.id[2]])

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
        self.assertTrue(e.E.all() and (e.ES ^ e.EW).all() and (e.ED ^ e.EF).all())
        self.assertTrue((e.EV == (e.prior_valid & e.priorV)).all())
        self.assertTrue((e.EF == (e.date == e.survey_start)).all())
        self.assertTrue((e.ES == (e.relative > 0)).all())

    def test_neighbours(self):
        z = read("selection")
        peers = read("peers").merge(self.e[["id", "day"]], validate="many_to_one")
        self.assertFalse(set(zip(z.day, z.code)) & set(zip(peers.day, peers.peer)))

    def test_paired(self):
        e = self.e.copy()
        e["day"] = pd.to_datetime(e.day)
        out = paired(e)
        for k, v in out.items():
            for f, n in v.items():
                self.assertAlmostEqual(n, self.r["paired"][k][f])
        both = e[e.prior_valid].groupby("day").EV.nunique()
        self.assertEqual(int(both.eq(2).sum()), out["all"]["days"])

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
