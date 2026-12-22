import sys; sys.path.insert(0, "/Users/hassan/WorkSpace/workspace/gupiaoWS/BusinessWeb/docs/research/full-rebacktest-2026-12-22/alt")
"""补充手核：L-131（BTC、ETH）净值、L-133、L-042 R2（em、us）。直接读原始输入，不 import 策略模块。追加到 VERIFY.md。"""
from lib import *
ok = []; lines = ['', '# 补充核对（verify2.py）', '']
def cmp(n, a, b, tol=1e-6): ok.append(abs(a - b) < tol); lines.append(f'- {n}：手算 {a:.6%}，净值文件 {b:.6%}，{"一致" if ok[-1] else "**不一致**"}')
rd = lambda p: pd.read_csv(p).set_index('date')
tb = {k[0]: k[1] for k in (l.strip().split(',') for l in open(ROOT + 'data-raw/crypto-trend/raw/fred-DGS3MO.csv')) if len(k) == 2 and k[1] not in ('', '.', 'DGS3MO')}
rate = lambda d: float(tb[max(k for k in tb if k < d)]) / 36500
q = json.load(open(RES + 'trend-frontier-2026-12-06/inputs/cm_eth_raw.json')); q = q if isinstance(q, list) else q['data']
eth = {x['time'][:10]: float(x['PriceUSD']) for x in q if x.get('PriceUSD') and x['time'][:10] <= '2026-11-26'}
btc = {r[0]: float(r[2]) for r in json.load(open(RES + 'recent-health-2026-11-30/inputs/bitstamp_btcusd_daily.json'))['rows'] if r[0] <= '2026-11-26'}
S3 = {x['id']: x for x in json.load(open(OUT + 's3.json'))}
for id, px in (('L-131/C1', btc), ('L-131/C2', eth)):
    n = rd(HERE + 'series/' + id.replace('/', '_') + '.csv'); sg = S3[id]['extra']['signals']; ds = sorted(px)
    for m in ('2020-04-30', '2022-01-31', '2022-06-30', '2023-02-28', '2025-02-28'):
        # 从原始价格独立重算状态与动态权重（只用 m 之前已实现的配对）
        me = {}
        for d in ds: me[d[:7]] = d
        ks = [k for k in sorted(me) if k <= m[:7]]; r = [px[me[b]] / px[me[a]] - 1 for a, b in zip(ks, ks[1:])]; st = {i: (1 if sum(r[i - 11:i + 1]) >= 0 else -1, 1 if r[i] >= 0 else -1) for i in range(11, len(r))}
        i = len(r) - 1; s, f = st[i]; a = .5
        if s != f:
            pr = [(st[j], r[j + 1]) for j in range(11, i)]; N = len(pr); u = [y for x, y in pr if x == (1, 1)]; v = [y for x, y in pr if x == (-1, -1)]; g = [y for x, y in pr if x == (s, f)]
            if N >= 36 and u and v and len(g) >= 3:
                den = (sum(u) - sum(v)) / N
                if den > 0: K = sum(y * y for y in u + v) / N / den; z = K * sum(g) / sum(y * y for y in g); a = min(1, max(0, .5 * (1 - z) if s == 1 else .5 * (1 + z)))
        w = ((1 - a) * s + a * f + 1) / 2; ok.append(abs(w - sg[m][3]) < 1e-9)
        e = ds[ds.index(m) + 1]; e1 = ds[ds.index(e) + 1]; p = ds[ds.index(e) - 1]; wp = float(n.weight[e]); gp = wp * px[e] / px[p] + (1 - wp) * (1 + rate(e)); cur = wp * px[e] / px[p] / gp
        lines.append(f'- {id} {m} 状态 ({s},{f})、快权重 a={a:.4f} → 目标 {w:.4f}（代码 {sg[m][3]:.4f}），{e} 收盘 {px[e]:.2f} 成交，换手 {abs(w - cur):.4f}')
        cmp(f'{id} {e}→{e1}', (1 - .001 * abs(w - cur)) * (w * px[e1] / px[e] + (1 - w) * (1 + rate(e1))) - 1, n.strategy[e1] / n.strategy[e] - 1)
D = '/private/tmp/bwrb/msci-root/.local/l133/msci/'; mk = json.load(open(RES + 'options-calendar-frontier-2026-12-06/spec-markets.json'))['markets']; F = json.load(open(RES + 'options-calendar-frontier-2026-12-06/inputs-fred.json'))
T = F.get('TB3MS') or json.load(open(RES + 'sell-in-may-intl-2026-11-30/inputs-fred.json'))['TB3MS']; T = {k[:7]: float(v) for k, v in (T.items() if isinstance(T, dict) else T)}
lv = [{str(x['calc_date'])[:6]: x['level_eod'] for x in json.load(open(f"{D}{k['code']}_GRTR_USD.json"))['indexes']['INDEX_LEVELS']} for k in mk]; n = rd('/private/tmp/bwrb/series/L-133_EW10.csv')
for m, p, w, k in (('2013-05', '2013-04', .5, .5), ('2020-11', '2020-10', 1., .5)):
    h = np.mean([x[m.replace('-', '')] / x[p.replace('-', '')] - 1 for x in lv]); e, e0 = (str(pd.Period(z).to_timestamp('M').date()) for z in (m, p)); cmp(f'L-133 10 国等权 {m}（仓位 {w}）', w * h + (1 - w) * T[p] / 1200 - .001 * k, n.strategy[e] / n.strategy[e0] - 1)
C = ['V+', 'V-', 'M+', 'M-', 'P+', 'P-', 'I+', 'I-', 'S+', 'S-']
for g, m in (('em', '2008-10'), ('us', '2001-01')):
    L = pd.read_csv(RES + f'style-rotation-2026-11-28/inputs/legs_{g}.csv').set_index('month'); k = list(L.index).index(m); n = rd(HERE + f'series/L-042_R2-{g}.csv')
    def W(j): return {(a if L[a].iloc[j - 12:j].sum() > L[b].iloc[j - 12:j].sum() else b): .2 for a, b in zip(C[::2], C[1::2])}
    w, w0 = W(k), W(k - 1); x = {a: v * (1 + L[a].iloc[k - 1]) for a, v in w0.items()}; z = sum(x.values()); to = sum(abs(w.get(a, 0) - x.get(a, 0) / z) for a in C); e, e0 = (str(q.to_timestamp('M').date()) for q in (pd.Period(m), pd.Period(m) - 1))
    lines.append(f'- L-042 R2-{g} {m}：{list(w)}，换手 {to:.3f}'); cmp(f'R2-{g} {m}', (1 - .001 * to) * sum(v * (1 + L[a].iloc[k]) for a, v in w.items()) - 1, n.strategy[e] / n.strategy[e0] - 1)
lines += ['', f'合计 {len(ok)} 项，一致 {sum(ok)} 项。']; open(HERE + 'VERIFY.md', 'a').write('\n'.join(lines) + '\n'); print('\n'.join(lines))
