"""L-088：死叉当日收盘卖改为次日收盘卖。只执行原脚本到 main= 一行为止（不写盘）。"""
from pathlib import Path
F = Path(__file__).resolve().parents[3] / 'trend-offense-cn-2026-11-30/run.py'
src = F.read_text().split('# 同平均仓位恒定持有')[0]
old = """                if buy_idx == j:
                    pend = "sell"
                else:
                    units = False
"""
assert src.count(old) == 1
import sys; sys.argv = ['run.py', str(F.parent)]
def go(s):
    g = {'__file__': str(F), '__name__': 'x'}; exec(compile(s, str(F), 'exec'), g); return g['main']
a, b = go(src), go(src.replace(old, '                pend = "sell"\n'))
for k in a: print(k, '旧', round(a[k]['cagr']*100, 2), round(a[k]['mdd']*100, 2), '次日卖', round(b[k]['cagr']*100, 2), round(b[k]['mdd']*100, 2))
for ref in ('holdCyb', 'H'):
    for k in ('C1', 'C2'):
        for n, m in (('旧', a), ('次日卖', b)):
            dr = (m[k]['cagr'] - m[ref]['cagr'])*100; dd = (m[ref]['mdd'] - m[k]['mdd'])*100
            print(k, '对', ref, n, 'Δ年化', round(dr, 2), 'Δ回撤', round(dd, 2), 'pass' if dr > dd and dr >= -1 else 'guard' if dr > dd else 'fail')
