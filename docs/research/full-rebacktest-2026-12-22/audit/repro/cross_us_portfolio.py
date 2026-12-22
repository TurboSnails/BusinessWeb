"""质询 manager/portfolio.py：自己写一遍组合，换成更新的汇率、首日收盘再平衡并收 0.1%，再加转债票息敏感性。只读 manager、us、cn、alt 的净值；DEXCHUS 2026-11 另从 FRED 公开 CSV 取。"""
import gzip, json, sys; from pathlib import Path; import numpy as np, pandas as pd
H = Path(__file__).resolve().parents[2]; V = Path('/private/tmp/bwrb/series'); END = pd.Timestamp('2026-11-27')
r = json.load(gzip.open(H.parent / 'cn-us-allocation-2026-11-30/inputs.json.gz'))['fred_dexchus']; old = pd.Series({pd.Timestamp(a): float(b) for a, b in (r.items() if isinstance(r, dict) else r) if b not in (None, '.', '')}).sort_index()
new = pd.to_numeric(pd.read_csv('/private/tmp/bwrb/audit/us/dexchus_nov.csv', index_col=0, parse_dates=True).iloc[:, 0], errors='coerce').dropna(); new = new[~new.index.isin(old.index)]; FX = {'旧': old, '新': pd.concat([old, new]).sort_index().loc[:END]}
nav = lambda p, c='strategy': pd.read_csv(p, parse_dates=['date']).set_index('date')[c]
u = {'持有标普': H / 'us/series/HOLD_SPX.csv', 'v2.2': H / 'us/series/L-007_v2.2.csv', 'R2': V / 'L-078_R2-live2021.csv', '回补': H / 'us/series/L-078_R1-1973.csv', 'MA10 100/70': H / 'us/series/L-027_MA10-100-70.csv'}; u = {k: nav(p) for k, p in u.items()}
W = H / 'cn/series'; A4, AL, LV = nav(W / 'L-004_etf4-510880.csv'), nav(W / 'L-152_base.csv'), nav(W / 'L-149_etf512890.csv'); H3 = nav(W / 'L-152_base.csv', 'benchmark'); C, CB = nav(H / 'alt/series/L-093_C1.csv'), nav(H / 'alt/series/L-093_C1.csv', 'benchmark'); PX, PB = nav(W / 'L-152_proxy-base.csv'), nav(W / 'L-152_proxy-base.csv', 'benchmark')
def port(parts, w, a, fx, mode, cost, cb=0.):
    q = []
    for p, usd in parts:
        if usd: f = FX[fx]; p = (p * f.reindex(p.index.union(f.index)).ffill().reindex(p.index)).dropna()
        q.append(p)
    d = pd.concat(q, axis=1).ffill().loc[a:END].dropna(); X = d.pct_change().fillna(0).values; ix = d.index; w = np.array(w, float); h = w.copy(); v = [1.]
    if cb: X[1:, 1] += cb * np.diff(ix.values).astype('timedelta64[D]').astype(int) / 365
    for i in range(1, len(ix)):
        turn = ix[i].year != ix[i - 1].year
        if turn and mode == '年末': h = w * h.sum()
        h = h * (1 + X[i])
        if turn and mode == '首日': t = h.sum(); h = w * (t - cost * np.abs(w * t - h).sum())
        v.append(h.sum())
    return pd.Series(v, ix)
def st(n): return 100 * ((n.iloc[-1] / n.iloc[0]) ** (365.25 / (n.index[-1] - n.index[0]).days) - 1), 100 * (n / n.cummax() - 1).min()
S = [('持有标普+双低+④现行', '持有标普', C, A4), ('v2.2+双低+④现行', 'v2.2', C, A4), ('R2+双低+④现行', 'R2', C, A4), ('v2.2+双低+④红利低波', 'v2.2', C, AL), ('R2+双低+④红利低波', 'R2', C, AL), ('回补+双低+④红利低波', '回补', C, AL), ('MA10+双低+④红利低波', 'MA10 100/70', C, AL), ('持有+双低+④红利低波', '持有标普', C, AL)]
def table(t, a, w, rows, B):
    print(f'\n{t} {a}'); V_ = [('manager 口径', '旧', '年末', 0, 0), ('新汇率', '新', '年末', 0, 0), ('新汇率 首日收盘 0.1%', '新', '首日', .001, 0)] + ([('同上 基准转债加票息0.6', '新', '首日', .001, .006)] if len(w) == 3 else [])
    for n, f, m, c, cb in V_:
        b = st(port(B, w, a, f, m, c, cb)); o = [f'{n}: 基准 {b[0]:.2f}/{b[1]:.2f}']
        for k, p in rows: s = st(port(p, w, a, f, m, c)); x = s[0] - b[0], b[1] - s[1]; o.append(f'{k} {x[0]:+.2f}/{x[1]:+.2f}{"过" if x[0] > x[1] and x[0] >= -1 else "不过"}')
        print(' | '.join(o))
table('80/10/10', '2019-12-31', [.8, .1, .1], [(k, [(u[a], 1), (c, 0), (p, 0)]) for k, a, c, p in S], [(u['持有标普'], 1), (CB, 0), (H3, 0)])
for a in ('2005-12-30', '2015-12-31'): table('80/20', a, [.8, .2], [(k + '+代理', [(u[k], 1), (PX, 0)]) for k in u], [(u['持有标普'], 1), (PB, 0)])
print('\n汇率末日', old.index[-1].date(), FX['新'].index[-1].date(), old.iloc[-1], FX['新'].iloc[-1])
