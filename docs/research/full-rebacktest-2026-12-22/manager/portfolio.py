"""组合层面的核对（manager 自算）。80 / 10 / 10 在计算前写定，不搜索；美股里「一半持有一半 R2」是看过结果后定的折中。每年第一个交易日收盘再平衡、成交额收 0.1%，
人民币计价，日净值回撤。按审计意见改过两处：汇率补到 2026-11-27；再平衡改为首日收盘之后（原来等于按上年最后一个收盘价）。
R2 在 2021 年前的管理期货是 AQR 模拟；A 股代理的红利低波 2013-12 前是指数回填；均线 100/70 没有预注册，只作对照。输入是 worker 交付的净值（R2 在 /private/tmp/bwrb/series，不入库）。"""
import gzip, json, pandas as pd, numpy as np
from pathlib import Path
H = Path(__file__).resolve().parents[1]; S = Path('/private/tmp/bwrb/series'); R = H.parent
raw = json.load(gzip.open(R / 'cn-us-allocation-2026-11-30/inputs.json.gz'))['fred_dexchus']
fx = pd.Series({pd.Timestamp(a): float(b) for a, b in (raw.items() if isinstance(raw, dict) else raw) if b not in (None, '.', '')}).sort_index()
nov = pd.read_csv('/private/tmp/bwrb/audit/us/dexchus_nov.csv', index_col=0, parse_dates=True).iloc[:, 0]
fx = pd.to_numeric(nov, errors='coerce').dropna().combine_first(fx).loc[:'2026-11-27']
def nav(p, c='strategy'): return pd.read_csv(p, parse_dates=['date']).set_index('date')[c]
END = pd.Timestamp('2026-11-27')
def mix(parts, a, b=END):
    d = pd.concat(parts, axis=1, keys=range(len(parts))); ix = d.loc[a:b].index
    d = d.ffill().loc[a:b].dropna(); r = d.pct_change().fillna(0); return r
def port(parts, w, a, b=END):
    r = mix(parts, a, b); w = np.array(w); h = w.copy(); o = []; y = r.index[0].year
    for t, x in zip(r.index, r.values):
        h = h * (1 + x)
        if t.year != y: n = h.sum(); n -= .001 * np.abs(w * n - h).sum(); h = w * n; y = t.year
        o.append(h.sum())
    return pd.Series(o, r.index)
def st(n): 
    y = (n.index[-1] - n.index[0]).days / 365.25; return (n.iloc[-1] / n.iloc[0]) ** (1 / y) - 1, (n / n.cummax() - 1).min()
def rmb(s): f = fx.reindex(s.index.union(fx.index)).ffill().reindex(s.index); return (s * f).dropna()
U = {'持有标普': rmb(nav(H/'us/series/HOLD_SPX.csv')), 'v2.2': rmb(nav(H/'us/series/L-007_v2.2.csv')),
     'R2': rmb(nav(S/'L-078_R2-live2021.csv')), '回补不加管期': rmb(nav(H/'us/series/L-078_R1-1973.csv')), 'MA10 100/70': rmb(nav(H/'us/series/L-027_MA10-100-70.csv'))}
A = {'④现行': nav(H/'cn/series/L-004_etf4-510880.csv'), '④统一分母': nav(H/'cn/series/L-004_etf4.csv'),
     '④+红利低波': nav(H/'cn/series/L-152_yearly.csv'), '持有红利低波ETF': nav(H/'cn/series/L-149_etf512890.csv')}
C = nav(H/'alt/series/L-093_C1.csv'); CB = nav(H/'alt/series/L-093_C1.csv', 'benchmark'); H3 = nav(H/'cn/series/L-152_base.csv', 'benchmark')
def show(title, rows, a, b=END):
    print(f'\n{title}  {a} → {b.date()}'); base = None
    for n, p, w in rows:
        c, m = st(port(p, w, a, b)); base = base or (c, m); d = (c-base[0])*100, (base[1]-m)*100
        print(f'  {n:26} 年化 {c*100:6.2f}  回撤 {m*100:7.2f}  差 {d[0]:+.2f}/{d[1]:+.2f} {"过" if d[0]>d[1] and d[0]>=-1 else "不过"}')
U['一半持有一半R2'] = port([U['持有标普'], U['R2']], [.5, .5], '1987-01-02')
hold = U['持有标普']; TIPS = {'v2.2', 'R2', '回补不加管期'}
A['④+红利低波(510880)'] = nav(H/'cn/series/L-152_yearly-510880.csv')
def passed(p, w, bp, bw, a):
    c, m = st(port(p, w, a)); b, k = st(port(bp, bw, a)); return (c-b)*100 > (k-m)*100 and (c-b)*100 >= -1
bp, bw = [hold, CB, H3], [.8, .1, .1]
rows = [('同市场同权重持有 80/10/10', bp, bw), ('只持有标普（人民币）', [hold], [1])]
for u in U:
    for k in ('④统一分母', '④现行', '④+红利低波', '④+红利低波(510880)'): rows.append((f'{u} + 双低 + {k}', [U[u], C, A[k]], bw))
show('短窗口：美股 80 / 可转债 10 / A 股 10', rows, '2019-12-31')
L, P4 = nav(H/'cn/series/L-152_proxy-yearly.csv'), nav(H/'cn/series/L-004_proxy3-2005.csv'); LB = nav(H/'cn/series/L-152_proxy-base.csv', 'benchmark')
bp, bw = [hold, LB], [.8, .2]
rows = [('同市场同权重持有 80/20', bp, bw), ('只持有标普（人民币）', [hold], [1])] + [(f'{u} + A股代理(④+红利低波)', [U[u], L], bw) for u in U] + [('持有标普 + A股代理(④ 现金)', [hold, P4], bw)]
show('长窗口（含 2008）：美股 80 / A 股代理 20，没有可转债', rows, '2005-12-30')
show('只看 2008 段', rows, '2007-10-31', pd.Timestamp('2009-12-31'))
show('2015 年底以后', rows, '2015-12-31')
print('\n2006–2022 每年初起算、都算到 2026-11-27，过线次数（80/20，窗口重叠）')
for n, p, w in rows[2:]: print(f'  {n:26}', sum(passed(p, w, bp, bw, f'{y-1}-12-31') for y in range(2006, 2023)), '/ 17')
