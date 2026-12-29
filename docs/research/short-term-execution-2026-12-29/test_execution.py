import unittest
from pathlib import Path

from run import episodes, read_balances, rows
from summarize import summarize


class TestEpisode(unittest.TestCase):
    def test_last_peak_first_trough(self):
        self.assertEqual(list(episodes([10,10,9,8,8,9,10,11,10,10])),
                         [(1,3,6), (7,8,None)])

    def test_no_decline(self):
        self.assertEqual(list(episodes([10,10,11,12])), [])

    def test_existing_cushion(self):
        # A larger starting balance alone must not count as protection.
        row = next(rows(["a","b","c"], [100,90,105], [120,110,120], [115,100,103]))
        self.assertEqual(row["net_ret"], 0)
        self.assertEqual(row["stress_ret"], -.05)
        self.assertEqual(row["recovered"], "c")

    def test_sign_and_denom(self):
        row = next(rows(["a","b"], [100,91], [120,116], [110,99]))
        self.assertEqual(row["net_ret"], .05)
        self.assertEqual(row["saved_cents"], 5)
        self.assertEqual(row["stress_saved_cents"], -2)
        self.assertFalse(row["recovered"])

    def test_all_drawdowns(self):
        days, h, x, stress = read_balances(Path(__file__).resolve().parent/"inputs")
        paired = list(rows(days, h, x, stress))
        # An independent description is a maximal consecutive run below a running high.
        import itertools
        highs = list(itertools.accumulate(h, max))
        submerged = [i for i, v in enumerate(h) if v < highs[i]]
        chunks = [list(g) for _, g in itertools.groupby(enumerate(submerged), lambda item: item[1]-item[0])]
        self.assertEqual(len(chunks), len(paired))
        for interval, r in zip(chunks, paired):
            p = interval[0][1]-1
            i = min((i for _,i in interval), key=lambda j: h[j])
            self.assertEqual((days[p], days[i]), (r["entry_date"], r["exit_date"]))
            self.assertEqual(r["saved_cents"], (x[i]-h[i])-(x[p]-h[p]))
            self.assertEqual(r["stress_saved_cents"], (stress[i]-h[i])-(stress[p]-h[p]))
        result = summarize(paired)
        for k in ("original","stress"):
            self.assertEqual(sum(result[k][f] for f in ("reduced","unchanged","worse")), len(chunks))


if __name__ == "__main__":
    unittest.main()
