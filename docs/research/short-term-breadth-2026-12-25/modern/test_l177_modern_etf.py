"""Compare the exported panel with a day-by-day reconstruction."""
import csv
import gzip
from math import fsum
import unittest

import numpy as np
import pandas as pd

import l177_modern_etf as modern


class ModernTest(unittest.TestCase):
    def test_recent_tie_and_tolerance(self):
        close = pd.DataFrame(np.ones((24, 9)), index=pd.bdate_range("2000-01-03", periods=24))
        close.iloc[-2] -= 5e-13
        close.iloc[-1] -= 3e-12
        h = modern.breadth(close)
        self.assertEqual(h.j.tolist(), close.index[-4:-1].tolist())
        self.assertEqual(h.n.tolist(), [0, 0, 1])
        self.assertEqual(h.l.tolist(), [0, 0, 1])
        self.assertEqual(h.u.tolist(), [0, 0, 0])

    def test_export_and_rules(self):
        close, opened = modern.load_modern()
        panel, history = modern.build_panel(close, opened)
        path = modern.HERE / "panel.csv.gz"
        data = path.read_bytes()
        self.assertEqual(data[4:8], bytes(4))
        self.assertEqual(data, modern.encode(panel))
        with gzip.open(path, "rt") as stream:
            reader = csv.DictReader(stream)
            self.assertEqual(reader.fieldnames, "date r p u l j n gross late".split())
            rows = list(reader)
        dates = close.index.strftime("%Y-%m-%d").tolist()
        c, o = close.values.tolist(), opened.values.tolist()
        start = dates.index("2001-01-02")
        self.assertEqual([x["date"] for x in rows], dates[start:-7])
        self.assertEqual(len(rows), 6507)

        # Use raw counts for comparisons and fixed equal-capital ETF positions.
        p, up, low, new = [1.], [0], [0], [False]
        groups = {name: ([], []) for name in "DUR"}
        for t in range(1, len(c) - 7):
            r = fsum(a / b - 1 for a, b in zip(c[t], c[t-1])) / 9
            p.append(p[-1] * (1 + r))
            up.append(sum(a > b for a, b in zip(c[t], c[t-1])))
            if t < 21:
                low.append(0)
                new.append(False)
                continue
            low.append(sum(x / min(prev) < 1 - 1e-12
                           for x, prev in zip(c[t], zip(*c[t-20:t]))))
            j = min(range(t-1, t-21, -1), key=p.__getitem__)
            new.append(p[t] / p[j] < 1 - 1e-12)
            if t < start:
                continue
            row = rows[t-start]
            self.assertEqual((row["j"], row["n"]), (dates[j], str(int(new[t]))))
            self.assertEqual((float(row["u"]), float(row["l"])), (up[t]/9, low[t]/9))
            self.assertAlmostEqual(float(row["r"]), r, places=14)
            self.assertAlmostEqual(float(row["p"]), p[t], places=11)
            gross, late = (fsum(a / b for a, b in zip(o[k+5], o[k])) / 9 - 1
                           for k in (t+1, t+2))
            self.assertAlmostEqual(float(row["gross"]), gross, places=14)
            self.assertAlmostEqual(float(row["late"]), late, places=14)
            if new[t]:
                groups["D"][low[t] < low[j]].append(gross)
                groups["U"][up[t] > up[j]].append(gross)
            if new[t-1] and r > 0:
                groups["R"][up[t] >= 6].append(gross)

        for name, nt, nc, net, control, diff in modern.summarize(panel, history):
            ref, trades = groups[name]
            self.assertEqual((nt, nc), (len(trades), len(ref)))
            after = fsum((1 + g) * 9995 / 10005 - 1 for g in trades) / len(trades)
            baseline = fsum(ref) / len(ref)
            np.testing.assert_allclose([net, control, diff], [after, baseline, after-baseline],
                                       atol=1e-14, rtol=0)


if __name__ == "__main__":
    unittest.main()
