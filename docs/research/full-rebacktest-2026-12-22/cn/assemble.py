"""合并各部分为 results.json，并打印总表。"""
import json, os, glob
H = os.path.dirname(os.path.abspath(__file__)); out = []
for s in ('etf', 'idx', 'l152', 'cal', 'rot', 'rotetf', 'liq', 'sizing', 'site'): out += json.load(open(f'/private/tmp/bwrb/cn/part_{s}.json'))
# 第二轮（交叉质询）补充：只往已有条目里加 round2 字段，不动主数字
_r = lambda s: json.load(open(f'/private/tmp/bwrb/cn/round2_{s}.json')); W = _r('swap'); LC = json.load(open(f'{H}/limitcheck.json')); E = {e['id']: e for e in out}
for t, i in (('510880', '-510880'), ('000922', '')):
    E[f'L-004/etf4{i}']['round2'] = {'换标的_9选4': W[f'换标的_{t}']['2018']['规则④']}; E[f'L-004/etf4-2020{i}']['round2'] = {'换标的_9选4': W[f'换标的_{t}']['2020']['规则④']}
    for k, n in (('base', '原方案'), ('yearly', '每年恢复')): E[f'L-152/{k}{i}']['round2'] = {'换标的_9选4': W[f'换标的_{t}']['2020'][f'L-152 {n}'], '红利腿换指数扣费': {a: b for a, b in W[f'红利腿换指数_{t}'].items() if a.startswith(n)}}
for k, v in LC.items():
    if k in E: E[k]['round2'] = {'开盘封涨跌停受阻': v['blocked'], '顺延后': v['after']}
def r(o):
    if isinstance(o, float): return round(o, 6)
    if isinstance(o, dict): return {k: r(v) for k, v in o.items()}
    if isinstance(o, list): return [r(v) for v in o]
    return o
json.dump(r(out), open(f'{H}/results.json', 'w'), ensure_ascii=False, indent=1)
f = lambda x: '   —  ' if x is None else f'{x:+.2%}'
def g(m): return '—' if m is None else f"{m['d_cagr']:+.1%}/{m['d_mdd']:+.1%}{'✓' if m['pass'] else '✗'}"
for e in out:
    s, b = e['strategy'], e['benchmark']; print(f"{e['id']:22s} {e['window'][0][:7]}~{e['window'][1][:7]} {s['cagr']:.2%}/{s['mdd']:.2%} vs {b['cagr']:.2%}/{b['mdd']:.2%} {'PASS' if e['pass'] else 'FAIL'} Sh {s['sharpe']:.2f}/{b['sharpe']:.2f} exp {e['avg_exposure']} to {e['turnover_per_year'] and round(e['turnover_per_year'],1)} p {e['placebo_p'] and round(e['placebo_p'],3)} boot {round(e['boot_p_pass'],2)}")
    print('     same-exp', g(e['same_exposure']), '| h1', g(e['segments']['first_half']), 'h2', g(e['segments']['second_half']), '15+', g(e['segments']['2015+']), '20+', g(e['segments']['2020+']), '23+', g(e['segments']['2023+']), '| 2x', g(e['robust']['cost2x']), 'dly', g(e['robust']['delay_1']), 'drop', g(e['robust']['drop_best_crisis']), (e['robust']['drop_best_crisis'] or {}).get('dropped'))
    print('     alt', {a['name']: g(a) + f" ({a['cagr']:.1%}/{a['mdd']:.1%})" for a in e['alt_benchmarks']}, '| crisis', {k: (round(v['strategy_mdd'], 3), round(v['benchmark_mdd'], 3)) for k, v in e['crisis'].items() if v})
