"""Run from repo root with research-py/.venv/bin/python -I."""
import hashlib
import json
import runpy
from pathlib import Path

import numpy as np
import pandas as pd

HERE = Path(__file__).resolve().parent
SPEC = hashlib.sha256((HERE / 'SPEC.md').read_bytes()).hexdigest()
assert SPEC == '5b1c88ff85176caddc7bda62be578ac7dcfd66d625b0054a293899e2f9937699'
root = HERE.parent / 'lowvol-broad-2026-12-16'
L = runpy.run_path(str(root / 'run.py'))
prior = json.loads((root / 'corrected.json').read_text())
assert prior['etfSha256'] == hashlib.sha256(L['source'].read_bytes()).hexdigest()
months = ['jan'] + [f'm{i}' for i in range(2, 13)]
variants = ['base', 'jan', 'semi', 'quarter', 'monthly', 'half', 'band1', 'band3',
            'band5', 'both', 'inner', 'fixed'] + months[1:]


def simulate(f, cost):
    # 每月首日收盘后，按当时的五份资产价值继续持有至下月首日收盘。
    idx = f.index
    x = f[['lv', 't0', 't1', 't2', 't3']].to_numpy()
    pos = f[['p0', 'p1', 'p2', 'p3']].to_numpy()
    starts = np.flatnonzero(idx.month[1:] != idx.month[:-1]) + 1
    out = {}
    for k in variants:
        v = np.array([.5] + [.125] * 4)
        nav = np.empty(len(f))
        turn, trades, left = 0., 0, 0
        for i in starts:
            m = idx[i].month
            if k == 'base' or (k in months and months[m-1] != k):
                continue
            if k not in months and (m-1) % {'semi': 6, 'quarter': 3, 'monthly': 1}.get(k, 12):
                continue
            units = v / x[left]
            prev, now = units * x[i-1], units * x[i]
            gap = .5 - prev[0] / prev.sum()
            if k.startswith('band') and abs(gap) <= int(k[4:]) / 100:
                continue
            nav[left:i] = x[left:i] @ units
            total = now.sum()
            delta = .5 * total - now[0]
            if k == 'fixed':
                delta = gap * prev.sum()
            if k == 'half':
                delta /= 2
            if k == 'inner':
                delta = 0.
            target = now.copy()
            target[0] += delta
            target[1:] *= (total - target[0]) / now[1:].sum()
            if k in ('both', 'inner'):
                target[1:] = (total - target[0]) / 4
            traded = abs(delta) + abs(target[1:] - now[1:]) @ pos[i]
            assert min(target) >= 0 and abs(target.sum() - total) < 1e-10
            turn += traded / total
            trades += int(traded > 1e-12)
            v, left = target * (1 - cost * traded / total), i
        nav[left:] = x[left:] @ (v / x[left])
        out[k] = (nav, trades, turn)
    for k, rule in [('base', None), ('jan', 'yearly')]:
        np.testing.assert_allclose(out[k][0], L['simulate'](f, cost, .5, rule)[0], atol=1e-11, rtol=0)
    for k, j in [('hold', 'h'), ('timing', 't')]:
        a = f[[j + str(i) for i in range(4)]].to_numpy()
        out[k] = ((a / a[0]).mean(axis=1), 0, 0.)
    return out


def metrics(paths, days):
    s = {k: (100 * (v[-1] ** (365.25 / days) - 1),
             100 * (v / np.maximum.accumulate(v) - 1).min()) for k, v in paths.items()}
    return {k: dict(ann=round(a, 6), dd=round(d, 6), **L['judge']((a, d), s['jan']))
            for k, (a, d) in s.items()}


def evaluate(f, cost, detail=False):
    idx = f.index
    raw = simulate(f, cost)
    paths = {k: v[0] for k, v in raw.items()}
    days = (idx[-1] - idx[0]).days
    rows = metrics(paths, days)
    if not detail:
        return rows
    for k, (_, trades, turn) in raw.items():
        rows[k].update(trades=trades, turnoverPct=round(100 * turn, 4))
    years, cuts = {}, {}
    for y in sorted(set(idx.year)):
        mask = idx.year == y
        a, b = np.flatnonzero(mask)[[0, -1]]
        years[str(y)] = {k: round(100 * (v[b] / v[max(a-1, 0)] - 1), 5) for k, v in paths.items()}
    for name, mask in [('exStrong', (idx >= L['STRONG'][0]) & (idx <= L['STRONG'][1]))] + [
            (y, idx.year == int(y)) for y in years]:
        keep = ~mask[1:]
        joined = {k: np.r_[1., (v[1:] / v[:-1])[keep].cumprod()] for k, v in paths.items()}
        cuts[name] = metrics(joined, int(np.diff(idx.values.astype('datetime64[D]')).astype(int)[keep].sum()))
    return dict(rows=rows, years=years, cuts=cuts)


def main():
    cases, rolling = {}, {}
    for cost in L['COSTS']:
        f = L['frame']('2020-01', prior['end'], cost, 'cash')
        for y in [2020, 2023]:
            case = cases[f'{y}-{cost}'] = evaluate(f.loc[str(y):], cost, True)
            old = next(c for c in prior['cases'] if c['start'].startswith(str(y)) and c['cost'] == cost)
            for k, j in [('base', 'base'), ('jan', 'yearly'), ('timing', 'timing'), ('hold', 'hold')]:
                for col in ['ann', 'dd']:
                    assert case['rows'][k][col] == old['rows'][j][col]
        windows = []
        for left in f.groupby(f.index.to_period('M')).head(1).index:
            right = left + pd.DateOffset(months=36)
            if right > f.index[-1]:
                break
            windows.append(evaluate(f.loc[left:right], cost))
        assert len(windows) == prior['rolling'][str(cost)]['windows']
        rolling[str(cost)] = {k: dict(n=len(windows), wins=sum(w[k]['passed'] for w in windows),
            median=round(float(np.median([w[k]['dR'] for w in windows])), 5),
            worst=min(w[k]['dR'] for w in windows)) for k in variants}
    cash = evaluate(L['frame']('2020-01', prior['end'], .001, 'cash15'), .001)
    assert cash['jan']['ann'] == prior['cases'][0]['rows']['yearCash']['ann']
    full = cases['2020-0.001']
    qualified = []
    for k in variants:
        row = full['rows'][k]
        passed = sum(c['rows'][k]['passed'] for c in cases.values())
        wins = [r[k]['wins'] for r in rolling.values()]
        ex = full['cuts']['exStrong'][k]
        if (passed == 4 and (row['dR'] >= .1 or row['dD'] <= -.5)
                and min(wins) >= .6 * len(windows) and ex['passed']):
            qualified.append(k)
        print(k, *(round(row[c], 3) for c in ['ann', 'dd', 'turnoverPct']), row['trades'],
              passed, *wins, round(ex['dR'], 3), ex['passed'], round(cash[k]['ann'], 3))
    print('qualified', qualified)
    (HERE / 'results.json').write_text(json.dumps(dict(spec=SPEC, end=prior['end'], cases=cases,
        rolling=rolling, cash15=cash, qualified=qualified), allow_nan=False, indent=2) + '\n')


if __name__ == '__main__':
    main()
