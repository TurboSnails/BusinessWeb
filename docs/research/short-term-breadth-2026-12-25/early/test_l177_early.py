"""Recompute the early panel and D/U/R statistics directly from raw returns."""
import csv
import gzip
import math
import unittest
import zipfile
from decimal import Decimal
from statistics import fmean

import numpy as np

from l177_early import OUTPUT, SOURCE, previous_min_day


def source_rows():
    with zipfile.ZipFile(SOURCE) as z, z.open(z.namelist()[0]) as f:
        lines = (line.decode('latin1') for line in f)
        for line in lines:
            if line.strip() == 'Average Value Weighted Returns -- Daily':
                break
        reader = csv.reader(lines)
        assert next(reader)[1:] == 'NoDur Durbl Manuf Enrgy Chems BusEq Telcm Utils Shops Hlth Money Other'.split()
        for day, *vals in reader:
            if not day.isdigit() or day >= '20010101':
                break
            yield f'{day[:4]}-{day[4:6]}-{day[6:]}', [Decimal(v) / 100 for v in vals]


def verify():
    dates, returns = zip(*source_rows())
    close = [1.] * 12
    market = 1.
    prices, series, up, lows, new = [], [], [], [], []
    samples = {k: ([], []) for k in 'DUR'}
    with gzip.open(OUTPUT, 'rt') as f:
        rows = csv.DictReader(f)
        assert rows.fieldnames == 'date r p u l j n gross late'.split()
        for t, day in enumerate(dates):
            r = sum(returns[t]) / 12
            market *= 1 + float(r)
            close = [x * (1 + float(y)) for x, y in zip(close, returns[t])]
            up.append(sum(y > 0 for y in returns[t]))
            if t >= 20:
                j = min(range(t - 1, t - 21, -1), key=series.__getitem__)
                new.append((series[j] - market) / series[j] > 1e-12)
                lows.append(sum((m - x) / m > 1e-12 for m, x in
                                zip(map(min, zip(*prices[-20:])), close)))
            else:
                new.append(False)
                lows.append(None)
            prices.append(close)
            series.append(market)
            if day < '1928' or t + 7 >= len(dates):
                continue

            # Direct five-return products for each industry, without price ratios.
            def hold(start):
                return fmean(math.prod(1 + y for y in industry) - 1
                             for industry in zip(*returns[start:start + 5]))

            gross = hold(t + 2)
            late = hold(t + 3)
            row = next(rows)
            assert (row['date'], row['j'], int(row['n'])) == (day, dates[j], int(new[t]))
            for k, x in dict(r=r, p=market, u=up[t]/12, l=lows[t]/12, gross=gross, late=late).items():
                assert math.isclose(float(row[k]), float(x), rel_tol=1e-13, abs_tol=1e-15), (day, k)
            if new[t]:
                samples['D'][lows[t] >= lows[j]].append(gross)
                samples['U'][up[t] <= up[j]].append(gross)
            if new[t-1] and r > 0:
                samples['R'][up[t] < 8].append(gross)
        assert next(rows, None) is None
    return samples


class EarlyPanelTest(unittest.TestCase):
    def test_latest_equal_low(self):
        p = np.ones(22)
        p[[0, 5, 19]] = 0.7
        p[20] = 0.6
        self.assertEqual(previous_min_day(p).tolist(), [19, 20])

    def test_full_panel(self):
        self.assertEqual(OUTPUT.read_bytes()[4:8], bytes(4))
        samples = verify()
        print('rule trigger control net control_gross difference')
        for rule, (trigger, control) in samples.items():
            net = fmean((1 + g) * 0.9995 / 1.0005 - 1 for g in trigger)
            base = fmean(control)
            print(rule, len(trigger), len(control), net, base, net - base)


if __name__ == '__main__':
    unittest.main()
