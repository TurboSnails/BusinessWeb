"""L-177 early US panel. All prices are synthetic industry closing levels."""
from pathlib import Path
import gzip
import zipfile

import numpy as np
import pandas as pd
from numpy.lib.stride_tricks import sliding_window_view

HERE = Path(__file__).resolve().parent
SOURCE = HERE.parents[3] / 'data-raw/short-term-dispersion/12daily.zip'
OUTPUT = HERE / 'panel.csv.gz'
EPS = 1e-12


def read_basis_points():
    rows = []
    with zipfile.ZipFile(SOURCE) as archive, archive.open(archive.namelist()[0]) as f:
        for line in f:
            if b'Average Value Weighted Returns -- Daily' in line:
                break
        names = next(f).decode().strip().split(',')[1:]
        assert len(names) == len(set(names)) == 12
        for line in f:
            if not line[:8].isdigit() or line[:4] > b'2000':
                break
            rows.append(line.decode().strip().split(','))
    frame = pd.DataFrame(rows, columns=['date', *names])
    dates = pd.to_datetime(frame.pop('date'), format='%Y%m%d')
    assert dates.is_unique and dates.is_monotonic_increasing
    assert (dates.iloc[0].year, dates.iloc[-1].year) == (1926, 2000)
    bp = frame.to_numpy(dtype=float) * 100
    assert np.isfinite(bp).all() and (bp > -9999).all()
    assert (np.abs(bp - bp.round()) < 1e-9).all()
    return dates.dt.strftime('%Y-%m-%d').to_numpy(), bp.round().astype(np.int64)


def previous_min_day(p):
    past = sliding_window_view(p[:-1], 20)
    return np.arange(19, len(p) - 1) - past[:, ::-1].argmin(axis=1)


def build(dates, bp):
    # Sum integer basis points before division to preserve exact zero days.
    r = bp.sum(axis=1) / (10000 * bp.shape[1])
    p = (1 + r).cumprod()
    px = (1 + bp / 10000).cumprod(axis=0)
    u = (bp > 0).mean(axis=1)
    past = sliding_window_view(px[:-1], 20, axis=0).min(axis=-1)
    low = (px[20:] < past * (1 - EPS)).mean(axis=1)
    t = np.flatnonzero(dates[:-7] >= '1928-01-01')
    assert t[0] >= 40
    j = previous_min_day(p)[t - 20]

    def gross(entry):
        return (px[entry + 5] / px[entry] - 1).mean(axis=1)

    return pd.DataFrame(dict(date=dates[t], r=r[t], p=p[t], u=u[t], l=low[t - 20],
                             j=dates[j], n=(p[t] < p[j] * (1 - EPS)).astype(int),
                             gross=gross(t + 1), late=gross(t + 2)))


def main():
    panel = build(*read_basis_points())
    with OUTPUT.open('wb') as raw, gzip.GzipFile(filename='', fileobj=raw, mode='wb', mtime=0) as out:
        out.write(panel.to_csv(index=False, lineterminator='\n').encode())
    print(panel.shape)
    print(panel.iloc[[0, -1]].to_string(index=False))


if __name__ == '__main__':
    main()
