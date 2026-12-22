import sys; sys.path.insert(0, "/Users/hassan/WorkSpace/workspace/gupiaoWS/BusinessWeb/docs/research/full-rebacktest-2026-12-22/alt")
"""换仓日手工核对：直接从原始输入文件重新取信号、成交价、费用，与 series/*.csv 的净值变化对照。不 import 各策略模块（转债用原始压缩列重新解码）。"""
from lib import *
import gzip
ok = []; lines = ['# 换仓日核对（verify.py 生成）', '', '每行：独立重取的信号 / 成交价 / 费用 → 手算收益，与净值文件比较。', '']
def ser_csv(id, d='series/'): return pd.read_csv((HERE + d if d == 'series/' else d) + id.replace('/', '_') + '.csv').set_index('date')
def cmp(name, hand, nav, tol=1e-6): ok.append(abs(hand - nav) < tol); lines.append(f'- {name}：手算 {hand:.6%}，净值文件 {nav:.6%}，{"一致" if ok[-1] else "**不一致**"}')
# 1 转债 C1 / C2 / X4：两个成交日到次日
o = json.load(gzip.open(RES + 'cbond-double-low-2026-11-30/inputs.json.gz')); P = json.load(open(OUT + 's1_picks.json')); DD = o['dates']
def dec(c, k, sc):
    v = o['cb_daily_cols'][c]; i = -1; i = 0; cur = 0; out = {}; pos = 0
    for a, b in zip(v['d'], v[k]):
        pos += a
        if b is not None: cur += b; out[DD[pos]] = cur / sc
    return out
for id in ('L-093/C1', 'L-093/C2', 'L-137/X4'):
    n = ser_csv(id)
    for q in (30, 75):
        T, e, nm = P[id][q]; T0, e0, nm0 = P[id][q - 1]; px = {c: dec(c, 'c', 1000) for c in set(nm) | set(nm0)}; pr = {c: dec(c, 'r', 100) for c in nm}
        f = lambda c, d: px[c][max(k for k in px[c] if k <= d)]
        # 旧持仓漂移后权重（期间无付息的近似核对：有付息的券另加）
        import re
        L = {x['SECURITY_CODE']: x for x in o['cb_list']}
        def cp(c, a, b):
            r = [float(z) for z in re.findall(r'(\d+(?:\.\d+)?)[%％]', L[c]['INTEREST_RATE_EXPLAIN'])]; v = pd.Timestamp(L[c]['VALUE_DATE']); s = 1.0
            for k, z in enumerate(r[:-1], 1):
                d = str((v + pd.DateOffset(years=k)).date()); d1 = next((x for x in DD if x >= d), None)
                if d1 and a < d1 <= b: i = DD.index(d1); s *= (f(c, d1) + z) / f(c, d1)
            return s
        g = {c: f(c, e) / f(c, e0) * cp(c, e0, e) / len(nm0) for c in nm0}; tot = sum(g.values()); w = {c: v / tot for c, v in g.items()}
        to = sum(abs((1 / len(nm) if c in nm else 0) - w.get(c, 0)) for c in set(nm) | set(w)); d1 = DD[DD.index(e) + 1]
        hold = sum(f(c, d1) / f(c, e) * cp(c, e, d1) for c in nm) / len(nm) - 1; ep = DD[DD.index(e) - 1]; old = sum(g[c] / f(c, e) * f(c, ep) / cp(c, ep, e) for c in nm0); r_e = tot / old * (1 - .0015 * to) - 1
        lines.append(f'- {id} 排序日 {T}、成交日 {e}：最低 3 只 ' + '；'.join(f'{c} 收盘 {f(c, T):.3f} 溢价 {pr[c][T]:.2f}% 双低 {f(c, T) + pr[c][T]:.2f} 成交 {f(c, e):.3f}' for c in nm[:3]) + f'；换手（买+卖）{to:.3f}，费用 {.0015 * to:.4%}')
        cmp(f'{id} {e} 当日（旧仓收益 − 费用）', r_e, n.strategy[e] / n.strategy[ep] - 1, 2e-5); cmp(f'{id} {d1} 次日（新仓等权）', hold, n.strategy[d1] / n.strategy[e] - 1)
# 2 港股分红日
A = json.load(gzip.open(RES + 'hk-dividend-2026-11-30/inputs.json.gz')); n = ser_csv('L-098/C2'); a = dict(A['em_3110_fqt0'])
for d, v in (A['yahoo_3110_divs'][5], A['yahoo_3110_divs'][-1]):
    ks = [k for k in n.index if k < d]; p = ks[-1]; d2 = next(k for k in n.index if k >= d); cmp(f'3110 除息 {d} 每份 {v}（Yahoo 分红表）：({a[d2]}+{v})/{a[p]}', (a[d2]) / a[p] - 1 + v / a[p], n.strategy[d2] / n.strategy[p] - 1, 2e-4)
h = dict(A['csi_h20914']); n = ser_csv('L-098/C1'); d0, d1 = '2018-02-05', '2018-02-06'; cmp(f'H20914 {d1}（扣 0.6%/年）', h[d1] / h[d0] * (.994 ** (1 / 365.25)) - 1, n.strategy[d1] / n.strategy[d0] - 1)
# 3 BTC K1：找两次切换
R = [[r[0]] + [float(x) for x in r[1:]] for r in json.load(open(RES + 'recent-health-2026-11-30/inputs/bitstamp_btcusd_daily.json'))['rows']]; ix = {r[0]: i for i, r in enumerate(R)}
n = ser_csv('L-039/K1-2018'); sw = n.index[1:][np.abs(np.diff(np.r_[0, n.weight.values[1:]])) > 0]
for d in (sw[3], sw[20]):
    i = ix[d] - 1; ma = sum(R[k][2] for k in range(i - 200, i)) / 200; sig = R[i - 1][2] >= ma; op, nx = R[i][1], R[i + 1][1]; r = (nx / op - 1) if sig else 0.0
    lines.append(f'- BTC {R[i-1][0]} 收盘 {R[i-1][2]:.2f} vs MA200 {ma:.2f} → {"持有" if sig else "空仓"}；{R[i][0]} 开盘 {op:.2f} 成交，费用 0.35%'); cmp(f'K1 {R[i][0]}→{d}', (1 + r) * .9965 - 1, n.strategy[d] / n.strategy[R[i][0]] - 1)
# 4 GHM：手算状态
def month_end(p): 
    m = {}
    for d in sorted(p): m[d[:7]] = d
    return m
q = {r[0]: r[2] for r in R}; me = month_end(q); s3 = {x['id']: x for x in json.load(open(OUT + 's3.json'))}
for m in ('2018-11', '2022-01'):
    ks = [k for k in sorted(me) if k <= m][-13:]; rr = [q[me[ks[i + 1]]] / q[me[ks[i]]] - 1 for i in range(12)]; S = 1 if sum(rr) >= 0 else -1; F = 1 if rr[-1] >= 0 else -1; g = s3['L-131/C1']['extra']['signals'][me[m]]; ok.append((g[0], g[1]) == (S, F)); lines.append(f'- L-131 BTC {me[m]}：12 月均收益 {sum(rr)/12:+.2%}、当月 {rr[-1]:+.2%} → 状态 ({S},{F})，代码 {g[:2]}，目标仓位 {g[3]:.3f}，次日收盘成交')
# 5 风格 R1：1999-12 与 2009-03 的信号
L = pd.read_csv(RES + 'style-rotation-2026-11-28/inputs/legs_dxus.csv').set_index('month'); s = ser_csv('L-042/R1-dxus')
for m in ('2000-01', '2009-04'):
    k = list(L.index).index(m); c = ((1 + L.iloc[k - 12:k, :10]).prod() - 1); t = c.sort_values(ascending=False, kind='stable').index[:3]; c0 = ((1 + L.iloc[k - 13:k - 1, :10]).prod() - 1).sort_values(ascending=False, kind='stable').index[:3]
    g = {x: (1 + L.iloc[k - 1][x]) / 3 for x in c0}; z = sum(g.values()); to = sum(abs((1 / 3 if x in t else 0) - g.get(x, 0) / z) for x in set(t) | set(c0)); e = str(pd.Period(m).to_timestamp('M').date()); p = str((pd.Period(m) - 1).to_timestamp('M').date())
    lines.append(f'- L-042 R1 {m}：入选 {list(t)}，换手 {to:.3f}'); cmp(f'R1-dxus {m}', (1 + L.iloc[k][list(t)].mean()) * (1 - .001 * to) - 1, s.strategy[e] / s.strategy[p] - 1)
# 6 五月：2008-05 与 2008-11 切换月
n = ser_csv('L-104/EW20', '/private/tmp/bwrb/series/'); M = '/private/tmp/bwrb/msci-root/.local/sell-in-may-intl/'; f = json.load(open(RES + 'options-calendar-frontier-2026-12-06/inputs-fred.json')); 
mk = [x['market'].replace(' ', '') for x in json.load(open(RES + 'sell-in-may-intl-2026-11-30/inputs-manifest.json'))['markets']]; lv = {k: {str(x['calc_date'])[:6]: x['level_eod'] for x in json.load(open(M + k + '_GRTR_USD.json'))['indexes']['INDEX_LEVELS']} for k in mk}
tbm = f.get('TB3MS') or json.load(open(RES + 'sell-in-may-intl-2026-11-30/inputs-fred.json'))['TB3MS']
for m, p, w in (('200805', '200804', .5), ('200811', '200810', 1.0)):
    h = np.mean([lv[k][m] / lv[k][p] - 1 for k in mk]); c = float(tbm[p[:4] + '-' + p[4:]]) / 1200; e = str(pd.Period(m[:4] + '-' + m[4:]).to_timestamp('M').date()); e0 = str(pd.Period(p[:4] + '-' + p[4:]).to_timestamp('M').date()); cmp(f'五月 20 国等权 {m}：指数 {h:+.2%}、仓位 {w}', w * h + (1 - w) * c - .0005, n.strategy[e] / n.strategy[e0] - 1)
# 7 RSRS：两次切换，np.polyfit 重算
S = {x['day']: [float(x[k]) for k in ('open', 'high', 'low', 'close')] for x in json.load(open(RES + 'cn-timing-frontier-2026-12-06/inputs/sina-000300.json')) if '2005-01-04' <= x['day'] <= END}; dy = sorted(S); H3 = {r[0]: r[1] for r in json.load(open(RES + 'cn-timing-frontier-2026-12-06/inputs/csindex-H00300.json'))['rows']}
n = ser_csv('L-135/C1'); sw = n.index[2:][np.abs(np.diff(n.weight.values[1:])) > 0]
def rs(t):
    b = []
    for u in range(t - 599, t + 1): lo = [S[d][2] for d in dy[u - 17:u + 1]]; hi = [S[d][1] for d in dy[u - 17:u + 1]]; b.append(np.polyfit(lo, hi, 1)[0])
    return (b[-1] - np.mean(b)) / np.std(b, ddof=1) * np.corrcoef(lo, hi)[0, 1] ** 2
for d in (sw[10], sw[60]):
    t = dy.index(d); z = rs(t - 1); R_ = H3[d] / H3[dy[t - 1]]; it = S[d][3] / S[d][0]; ov = R_ / it; ch = 1.015 ** ((pd.Timestamp(d) - pd.Timestamp(dy[t - 1])).days / 365.25); hand = (.999 * it * ch if z > 0 else ov * .999) - 1; lines.append(f'- RSRS {dy[t-1]} 得分 {z:+.3f} → {"买入" if z > .7 else "卖出"}；{d} 开盘 {S[d][0]:.2f}、收盘 {S[d][3]:.2f}'); cmp(f'RSRS {d}', hand, n.strategy[d] / n.strategy[dy[t - 1]] - 1)
# L-135 C2：两次切换
n = ser_csv('L-135/C2'); sg = {x['id']: x for x in json.load(open(OUT + 's6.json'))}['L-135/C2']['extra']['signals']; sw = n.index[2:][np.abs(np.diff(n.weight.values[1:])) > 0]
for d in (sw[0], sw[4]):
    t = dy.index(d); m = dy[t - 2]; hs = m in sg; w1 = n.weight[d]; ok.append(hs and sg[m] == w1 and m[:7] != dy[t - 1][:7]); c = 1.015 ** ((pd.Timestamp(d) - pd.Timestamp(dy[t - 1])).days / 365.25); hand = (H3[d] / H3[dy[t - 1]] if w1 else c) * .999 - 1; lines.append(f'- 52 周高点：{m} 月末信号 {sg.get(m)}，{dy[t-1]} 收盘成交'); cmp(f'52 周高点 {d}', hand, n.strategy[d] / n.strategy[dy[t - 1]] - 1)
lines += ['', f'合计 {len(ok)} 项，一致 {sum(ok)} 项。']; open(HERE + 'VERIFY.md', 'w').write('\n'.join(lines) + '\n'); print('\n'.join(lines))
