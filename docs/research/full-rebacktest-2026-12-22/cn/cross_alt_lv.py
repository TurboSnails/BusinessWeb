"""核对 alt/CROSS-cn.md：红利低波（H20269）对普通中证红利（H00922），发布前后。用我自己的指数读取，不 import alt。输出 cross-alt-lv.json。"""
import json, os, sys
import numpy as np, pandas as pd
H = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, H); sys.dont_write_bytecode = True
from lib import idx
L = pd.concat([idx(c) for c in ('H20269', 'H00922', 'H00300')], axis=1).dropna(); L.columns = ['低波', '红利', '沪深300']; L.index = L.index.astype(str).str[:10]; L = L[L.index <= '2026-11-30']; R = {}
for n, a, z in (('回填 2005-12-30–2013-12-19', '2005-12-30', '2013-12-19'), ('发布后 2013-12-19 起', '2013-12-19', '2026-11-30'), ('发布后至 2020-06', '2013-12-19', '2020-06-30'), ('2020-07 起', '2020-06-30', '2026-11-30')):
    x = L[(L.index >= a) & (L.index <= z)]; y = (pd.Timestamp(x.index[-1]) - pd.Timestamp(x.index[0])).days / 365.25; g = 100 * ((x.iloc[-1] / x.iloc[0]) ** (1 / y) - 1); m = 100 * (x / x.cummax() - 1).min()
    R[n] = dict(年化=g.round(2).to_dict(), 回撤=m.round(2).to_dict(), 对红利=round(g['低波'] - g['红利'], 2), 对沪深300=round(g['低波'] - g['沪深300'], 2)); print(n, x.index[0], x.index[-1], R[n])
json.dump(R, open(H + '/cross-alt-lv.json', 'w'), ensure_ascii=False, indent=1)
