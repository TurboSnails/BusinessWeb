"""F5：L-142 里对照不是「标普 / 本地大盘」的过线行，换成合同规定的基准后重判。数字全部取自各研究 results.json。"""
import json
from pathlib import Path
R = Path(__file__).resolve().parents[3]
J = lambda d: json.loads((R / d / 'results.json').read_text())
def judge(c, h):
    dr, dd = c[0] - h[0], h[1] - c[1]
    return f"Δ年化 {dr:+.2f} Δ回撤 {dd:+.2f} → {'pass' if dr > dd and dr >= -1 else 'guard' if dr > dd else 'fail'}"
p = lambda s, a='cagr', m='maxDd': (100 * s[a], 100 * s[m])
tm = J('trend-momentum-2026-11-26'); us = p(tm['report']['refs']['US']['full'])
cm = J('country-momentum-2026-11-26'); xm = J('cross-market-combo-2026-11-30')['main']; cu = J('cn-us-allocation-2026-11-30')['stats']
gt = J('etf-hk-cross-frontier-2026-12-06')
rows = []
for k in ('T1', 'T2'): rows.append(('L-036', k, p(tm['main'][k]['full']['cand']), p(tm['main'][k]['full']['bench']), us, '美国市场'))
for k in ('C1', 'C2'): rows.append(('L-034', k, p(cm['main'][k]['full']['cand']), p(cm['main'][k]['full']['bench']), us, '美国市场（同窗口 1978-01~2025-12）'))
q = lambda s: p(s, 'ann', 'mdd')
for k in ('C1', 'C2'):
    c = {'C1': (9.92, -19.59), 'C2': (9.58, -15.06)}[k]
    for n, l in (('SPXi', '标普（人民币）'), ('H300', '沪深300')): rows.append(('L-106', k, c, q(xm['B']), q(xm[n]), l))
s = lambda x: (x['ann'], x['mdd'])
for n, l in (('U', '美股'), ('A', 'A 股')): rows.append(('L-102', 'C1', s(cu['C1']), s(cu['B']), s(cu[n]), l))
rows.append(('L-136', 'C1', (8.07, -9.49), p(gt['main']['B'], m='mdd'), p(gt['main']['H'], m='mdd'), '沪深300'))
for a, k, c, b, h, l in rows: print(a, k, f'{c[0]:.2f}/{c[1]:.2f}', '| 原对照', judge(c, b), '|', l, f'{h[0]:.2f}/{h[1]:.2f}', judge(c, h))
