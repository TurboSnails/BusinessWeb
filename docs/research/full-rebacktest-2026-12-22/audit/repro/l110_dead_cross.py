"""F3b：L-110 / L-109 影子择时腿死叉当日收盘卖。改次日收盘卖，重算 lv_fuse 与 L-109 S1–S5。拦住写盘，只读。"""
import contextlib, io, sys, pathlib
sys.dont_write_bytecode = True
H = pathlib.Path(__file__).resolve().parents[3] / 'dividend-spread-variants-2026-11-30'
sys.path.insert(0, str(H))
pathlib.Path.write_text = lambda self, *a, **k: 0      # 旧脚本会覆写结果文件，拦掉
import numpy as np, pandas as pd
pd.DataFrame.to_csv = lambda self, *a, **k: None
import _base as b
orig = b.run_timing
def nxt(close, style=True, cost=b.COST):
    gold, dead = b.macd_cross(close); v = close.to_numpy(float); n = b.N
    pos = np.zeros(n, int); nav = np.ones(n); held = False; pend = None; ev = []
    for i in range(n):
        if i: nav[i] = nav[i-1] * (v[i] / v[i-1] - b.FEE if held else 1 + b.RF)
        if pend is not None:
            nav[i] *= 1 - cost; held = pend == 'buy'; ev.append({'date': str(b.CAL[i].date()), 'side': pend, 'price': v[i]}); pend = None
        if i >= 120:
            if not held and gold[i] and (b.BULL[i] or not style): pend = 'buy'
            elif held and dead[i]: pend = 'sell'
        pos[i] = held
    return {'nav': nav, 'position': pos, 'events': ev, 'first': 120}
def go():
    for m in ('erp_channel', 'lv_fuse', 'run'): sys.modules.pop(m, None)
    with contextlib.redirect_stdout(io.StringIO()):
        import lv_fuse as L
    return L.res
A = go(); b.run_timing = nxt; B = go()
for w in ('2008 起（回填段）', '2014 起'):
    print('==', w)
    for k in A: print(f"  {k:36s} 旧 {A[k][w]['annual']*100:6.2f}/{A[k][w]['mdd']*100:6.2f}  次日卖 {B[k][w]['annual']*100:6.2f}/{B[k][w]['mdd']*100:6.2f}")
