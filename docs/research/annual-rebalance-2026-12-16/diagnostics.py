"""事后执行敏感性，不据此选择日期。与 run.py 的目标权重法分别实现。"""
import json
import runpy
from pathlib import Path
HERE = Path(__file__).resolve().parent
module = runpy.run_path(str(HERE / "run.py"))
L, metrics, prior = (module[k] for k in ("L", "metrics", "prior"))

import numpy as np
import pandas as pd

rules = dict(jan=12, semi=6, quarter=3, monthly=1, m7=12)
main = json.loads((HERE / 'results.json').read_text())


def check(f, cost, delay=0, fixed=False):
    idx = f.index
    lv = f.lv.to_numpy() / f.lv.iloc[0]
    legs = f[['t0', 't1', 't2', 't3']].to_numpy()
    legs = legs / legs[0]
    timing = legs.mean(axis=1)
    active = (legs * f[['p0', 'p1', 'p2', 'p3']].to_numpy()).mean(axis=1) / timing
    starts = np.flatnonzero(idx.month[1:] != idx.month[:-1]) + 1
    paths = {}
    for k, step in rules.items():
        a, b = .5, .5
        nav = np.empty(len(idx))
        last = 0
        for j in starts:
            i = j + delay
            if (idx[j].month - (7 if k == 'm7' else 1)) % step or i >= len(idx):
                continue
            assert idx[i].month == idx[j].month
            nav[last:i] = a * lv[last:i] + b * timing[last:i]
            t = i-1 if fixed else i
            transfer = (a * lv[t] - b * timing[t]) / 2
            fee = abs(transfer) * (1 + active[i]) * cost
            total = a * lv[i] + b * timing[i]
            a = (a - transfer / lv[i]) * (1 - fee / total)
            b = (b + transfer / timing[i]) * (1 - fee / total)
            last = i
        nav[last:] = a * lv[last:] + b * timing[last:]
        paths[k] = nav
    return metrics(paths, (idx[-1] - idx[0]).days)


def diagnose(cost):
    f = L['frame']('2020-01', prior['end'], cost, 'cash')
    ref = main['cases'][f'2020-{cost}']['rows']
    tests = {}
    for lag in (0, 1, 5, 10):
        for fixed in (True, False):
            rows = check(f, cost, lag, fixed)
            if lag == 0:
                for k in (['jan'] if fixed else rules):
                    for col in ('ann', 'dd'):
                        assert rows[k][col] == ref['fixed' if fixed else k][col]
            tests[f'{lag}-{fixed}'] = rows
    for year in [2022, 2023, 2024, 2025]:
        tests[str(year)] = check(f.loc[:str(year)], cost)
    wins = []
    for left in f.groupby(f.index.to_period('M')).head(1).index:
        right = left + pd.DateOffset(months=36)
        if right > f.index[-1]:
            break
        wins.append(check(f.loc[left:right], cost))
    for k in list(rules)[1:]:
        assert sum(w[k]['passed'] for w in wins) == main['rolling'][str(cost)][k]['wins']
    return dict(tests=tests, windows=wins, returnsWins={k: sum(bool(w[k]['dR'] > 0) for w in wins) for k in list(rules)[1:]})


if __name__ == '__main__':
    results = {str(c): diagnose(c) for c in L['COSTS']}
    (HERE / 'diagnostics.json').write_text(json.dumps(results, indent=2, allow_nan=False) + '\n')
    for cost, d in results.items():
        print(cost, d['returnsWins'])
        for key, t in d['tests'].items():
            print(key, *(round(t[k]['dR'], 3) for k in list(rules)[1:]))
    # 仅将总览实际使用的字段交给前端。
    full = main['cases']['2020-0.001']['rows']
    diag = results['0.001']
    overview = dict(end=main['end'], jan=full['jan'], semi=full['semi'],
                    wins=diag['returnsWins']['semi'], windows=len(diag['windows']),
                    through2025=diag['tests']['2025']['semi']['dR'],
                    delayed=diag['tests']['5-False']['semi']['dR'])
    (HERE / 'overview.json').write_text(json.dumps(overview, indent=2, allow_nan=False) + '\n')
