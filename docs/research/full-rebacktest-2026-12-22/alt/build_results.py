import sys; sys.path.insert(0, "/Users/hassan/WorkSpace/workspace/gupiaoWS/BusinessWeb/docs/research/full-rebacktest-2026-12-22/alt")
"""合并各部分 -> results.json。"""
from lib import *
cap = json.load(open(OUT + 's1b.json')); R = []
for p in ('s1', 's2', 's3', 's4', 's5', 's6', 's7hk', 's7cn'):
    for x in json.load(open(OUT + p + '.json')):
        if x['id'] in cap: x['extra']['capacity'] = cap[x['id']]
        R.append(x)
def clean(o):
    if isinstance(o, dict): return {k: clean(v) for k, v in o.items()}
    if isinstance(o, list): return [clean(v) for v in o]
    if isinstance(o, float): return None if o != o else round(o, 6)
    return o
json.dump(clean(R), open(HERE + 'results.json', 'w'), ensure_ascii=False, indent=1)
f = lambda v: '—' if v is None else f'{v:+.1%}'
for x in R:
    print(x['id'], x['window'], '| C %.2f%%/%.1f%% B %.2f%%/%.1f%%' % (100 * x['strategy']['cagr'], 100 * x['strategy']['mdd'], 100 * x['benchmark']['cagr'], 100 * x['benchmark']['mdd']), 'PASS' if x['pass'] else 'fail', '| seg', {k: ('P' if v['pass'] else 'F') + f(v['d_cagr']) + '/' + f(v['d_mdd']) if v else None for k, v in x['segments'].items()}, '| rob', {k: ('P' if v['pass'] else 'F') + f(v['d_cagr']) + '/' + f(v['d_mdd']) if v else None for k, v in x['robust'].items()}, 'same', x['same_exposure']['vs_pass'], f(x['same_exposure']['vs_d_cagr']), '| 2008', x['crisis']['2008'] and [round(v, 3) for v in x['crisis']['2008'].values()], 'p', x['placebo_p'] and round(x['placebo_p'], 3), 'boot', x['boot_p_pass'], 'to', x['turnover_per_year'] and round(x['turnover_per_year'], 2), 'exp', round(x['avg_exposure'], 2))
