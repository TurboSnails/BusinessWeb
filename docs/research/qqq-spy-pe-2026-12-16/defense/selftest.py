#!/usr/bin/env python3
"""自检：python3 -I defense/selftest.py [数据目录]；结果写 defense/checks.txt，失败则非零退出。"""
import sys, os, csv, math
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import numpy as np
import qqq_defense as Q

ddir = os.path.abspath(sys.argv[1]) if len(sys.argv) > 1 else os.path.dirname(Q.HERE)
D, runs, summ, erows, crows = Q.main(ddir)
out = []; bad = 0


def ok(name, cond, info=''):
    global bad
    bad += not cond
    out.append(('PASS' if cond else 'FAIL') + '  ' + name + ('  | ' + info if info else ''))


# 1 无前视：信号日=成交日前一交易日；截断/扰动信号日之后的数据，信号不变
full = runs[('full', 'QQQ')]['recs']
ok('信号日 = 成交日前一交易日', all(D.cal.index(x['trade_date']) - 1 == D.cal.index(x['sig_date']) for x in full))
rng = np.random.default_rng(0); same = True
qc, qa = D.qclose.copy(), D.qadj.copy()
for x in full + runs[('early_start', 'QQQ')]['recs']:
    s = D.cal.index(x['sig_date'])
    for kind, L in (('close', 200), ('adj', 200), ('close', 250)):
        a = D.signal(x['month'], kind, L)
        D.qclose = qc.copy(); D.qadj = qa.copy()
        D.qclose[s + 1:] *= rng.uniform(0.5, 1.5, len(qc) - s - 1); D.qadj[s + 1:] *= rng.uniform(0.5, 1.5, len(qa) - s - 1)
        same &= a == D.signal(x['month'], kind, L)
        D.qclose, D.qadj = qc, qa
ok('扰动信号日之后的价格，三种信号均不变', same)
x0 = full[0]; T = D.cal.index(x0['sig_date'])
ok('2000-04 信号手算复核', x0['sma'] == math.fsum(D.qclose[T - 199:T + 1]) / 200 and x0['off'] == (D.qclose[T] < x0['sma']))
ok('提前起点 2000-01：200 日够、250 日不够', D.signal('2000-01') is not None and D.signal('2000-01', L=250) is None,
   '信号日 1999-12-30 前共 %d 个交易日' % (D.cal.index(D.signal('2000-01')[1]) + 1))
ok('全期 2000-04 起 250 日够', D.signal('2000-04', L=250) is not None)

# 2 GLD 起点
ok('GLD 首交易日/首月末', str(D.first['GLD']) == '2004-11-18' and str(D.cal[D.me['2004-11']]) == '2004-11-30')
ok('GLD 上市前价格为空（不拼接）', np.isnan(D.P[2, :D.cal.index(D.first['GLD'])]).all())
try:
    Q.run(D, 'E', '2004-11', '2005-12'); ok('E 不能早于 2004-12', False)
except AssertionError:
    ok('E 早于 2004-12 起算会报错', True)
E = runs[('common', 'E')]['recs']
ok('E 首个收益月 = 2004-12', E[0]['month'] == '2004-12')
mrows = list(csv.DictReader(open(os.path.join(Q.HERE, 'monthly.csv'))))
ok('monthly.csv 中 2004-12 前 E/GLD 为空', all(r['ret_E'] == '' and r['r_GLD'] == '' for r in mrows if r['month'] < '2004-12')
   and all(r['ret_E'] != '' for r in mrows if r['month'] >= '2004-12'))
ok('summary 中起点早于 2004-12 的区间无 E 数值', all(r['CAGR'] is None for r in summ if r['scheme'] == 'E' and r['start'] < '2004-12'))

# 3 费用
allr = [(k, R) for k, R in runs.items() if R]
e1 = max(abs(x['cost'] - R['cost'] * x['traded']) / x['Vpre'] for _, R in allr for x in R['recs'])
ok('每次交易 费用 = c×买卖额（含 ETF 与 RF）', e1 < 1e-14, 'max rel err %.1e' % e1)
ok('建仓净值 = 1/(1+c)', all(abs(R['recs'][0]['Vpost'] - 1 / 1.001) < 1e-15 and R['recs'][0]['Vpre'] == 1 for _, R in allr))
ok('各区间独立建仓（首月 Vpre=1）', all(R['recs'][0]['Vpre'] == 1.0 for _, R in allr))
q = runs[('full', 'QQQ')]
ok('QQQ 基准 = adj 比值/(1+c)，期中零换手', abs(q['recs'][-1]['Vend'] - D.P[0, D.me['2026-11']] / D.P[0, D.me['2000-03']] / 1.001) < 1e-12
   and all(x['traded'] == 0 for x in q['recs'][1:]))


def brute(sch, a, b, c):        # 独立实现：不动点迭代求解费用
    V = 1.0; h = np.zeros(4)
    for m in D.months(a, b):
        T0, T1 = D.me[Q.prev_ym(m)], D.me[m]
        w = Q.OFF[sch] if D.signal(m)[0] else Q.ON
        x = V
        for _ in range(200): x = V - c * np.abs(w * x - h).sum()
        g = np.array([D.P[i, T1] / D.P[i, T0] if w[i] else 1 for i in range(3)] + [1 + D.rf[m]])
        h = w * x * g; V = h.sum()
    return V
for s in 'ABCD':
    v = runs[('full', s)]['recs'][-1]['Vend']; vb = brute(s, '2000-04', '2026-11', 0.001)
    ok('独立重算全期 %s 期末净值' % s, abs(v / vb - 1) < 1e-12, '%.10f vs %.10f' % (v, vb))
v = runs[('common', 'E')]['recs'][-1]['Vend']; vb = brute('E', '2004-12', '2026-11', 0.001)
ok('独立重算共同期 E 期末净值', abs(v / vb - 1) < 1e-12)
R0 = Q.run(D, 'D', '2000-04', '2026-11', cost=0.0)
ok('c=0 时净值 = 月度 w·r 连乘', abs(R0['recs'][-1]['Vend'] - brute('D', '2000-04', '2026-11', 0.0)) < 1e-10)
ok('期末不清仓（末月之后无交易）', all(R['recs'][-1]['Vend'] == R['dv'][-1] for _, R in allr))

# 4 日线与月末一致
e2 = 0.0; n_ok = True
for _, R in allr:
    pos = {d: i for i, d in enumerate(R['dd'])}
    e2 = max(e2, max(abs(R['dv'][pos[x['end_date']]] - x['Vend']) for x in R['recs']))
    n_ok &= len(R['dd']) == D.me[R['b']] - D.me[Q.prev_ym(R['a'])] + 1 and R['dv'][0] == 1.0
ok('日线净值在每个月末 = 月度净值', e2 == 0.0, 'max abs diff %.1e' % e2)
ok('日线覆盖区间全部交易日、起点=1', n_ok)
ok('日线最大回撤不浅于月末回撤', all(r['mdd_daily'] <= r['mdd_month'] + 1e-15 for r in summ if r.get('mdd_daily') is not None))
x = runs[('full', 'C')]; r = next(r for r in x['recs'] if r['off'])
idx = [k for k, d in enumerate(x['dd']) if r['trade_date'] <= d <= r['end_date']]
n = len(idx) - 1; rat = x['dv'][idx[2:]] / x['dv'][idx[1:-1]]
ok('全 RF 月内日净值按交易日等比增长', np.allclose(rat, (1 + D.rf[r['month']]) ** (1 / n), rtol=0, atol=1e-14) and idx[0] > 0
   and abs(x['dv'][idx[1]] / r['Vpost'] - (1 + D.rf[r['month']]) ** (1 / n)) < 1e-15, r['month'])

# 5 RF 来源
ok('RF 2026-10 = French 0.36%', abs(D.rf['2026-10'] - 0.0036) < 1e-15)
ok('RF 2026-11 = BIL adj 比值-1', abs(D.rf['2026-11'] - (91.37300109863281 / 91.09590148925781 - 1)) < 1e-15, '%.6f' % D.rf['2026-11'])
d1 = max(abs(float(r['ff_rf']) - D.rf[r['date'][:7]]) for r in D.prices if r['ff_rf'])
ok('prices.csv ff_rf 与 ff.zip 一致（仅核对）', d1 < 1e-9, 'max diff %.1e' % d1)
dq = []
for a, b in zip(D.prices, D.prices[1:]):
    T0, T1 = D.cal.index(Q.dt.date.fromisoformat(a['date'])), D.cal.index(Q.dt.date.fromisoformat(b['date']))
    dq.append(abs(float(b['qqq_adj']) / float(a['qqq_adj']) - D.P[0, T1] / D.P[0, T0]))
out.append('INFO  prices.csv qqq_adj 月收益与 QQQ.json 最大差 %.2e（仅参考，回测只用 json）' % max(dq))

# 6 事件分解闭合：各事件净相对贡献连乘 = 期末净值比（开仓月为全仓 QQQ）
for s in 'ABCD':
    t = next(r['rel_contrib_net'] for r in erows if r['episode'] == 'ALL' and r['scheme'] == s)
    ratio = runs[('full', s)]['recs'][-1]['Vend'] / q['recs'][-1]['Vend']
    ok('事件贡献连乘闭合 %s' % s, abs(1 + t - ratio) < 1e-12, '%.6f' % ratio)
ok('全期 2000-04 首月为全仓 QQQ', not full[0]['off'])
# 7 平均仓位固定组合
w = Q.avg_w(runs[('full', 'C')]); fo = sum(x['off'] for x in full) / len(full)
ok('C 全期平均目标仓位 = 减仓月占比', abs(w[3] - fo) < 1e-15 and abs(w[0] - 1 + fo) < 1e-15, 'RF=%.4f' % fo)

with open(os.path.join(Q.HERE, 'checks.txt'), 'w', encoding='utf-8') as f:
    f.write('\n'.join(out) + '\n%d FAIL\n' % bad)
print('\n'.join(out)); print(bad, 'FAIL')
sys.exit(bad > 0)
