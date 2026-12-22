"""交叉质询 N9：L-037（KF 行业）与 L-026 P2 只改成交日（信号月最后一日收盘 → 次月首日收盘），其余不变。用自己的引擎，按日净值。"""
import sys; from pathlib import Path; sys.path.insert(0, str(Path(__file__).resolve().parent))
from common import *
M = Mkt(); fk = kf('F-F_Research_Data_Factors', True); mk = on_calendar(fk['Mkt-RF'] + fk['RF'], M.d).fillna(0).to_numpy(); nd = pd.Series(1, M.d).groupby(M.m).transform('sum').to_numpy()
K = kf('12_Industry_Portfolios', True).drop(columns='Other'); Km = kf('12_Industry_Portfolios', False).drop(columns='Other'); cols = list(K.columns)
sec = np.nan_to_num(np.column_stack([on_calendar(K[c], M.d) for c in cols]) - .001 / 12 / nd[:, None])
def two(nm, sm, R, W, rate, end):
    o = []
    for lab, ex in (('当月末', [M.day(m + 1) - 1 for m in sm]), ('次月首日', [M.day(m + 1) for m in sm])):
        b = Book(M.d, R, M.c, np.array(ex), M.end(end), rate); s = b.run(W); a = M.day(sm[0] + 1) - b.a; s = s[a:] / s[a]; d = b.index[a:]; h = np.cumprod(np.r_[1, 1 + mk[b.a + a + 1:b.end + 1]]); z = cmp(s, h, d); o.append(z)
        print(f"{nm} {lab}: {z['cagr']*100:.2f}/{z['mdd']*100:.2f} 对 KF 大盘 {z['d_cagr']*100:+.2f}/{z['d_mdd']*100:+.2f} {z['pass']}")
    print(f"   改成交日：年化 {(o[1]['cagr']-o[0]['cagr'])*100:+.2f}")
for k, f in (('S1', mom_s1), ('S2', mom_s2)):
    P = pd.DataFrame(top3(f(Km).fillna(-9).to_numpy(), cols), Km.index)
    for a in ('1927-12', '1999-12', '2014-12'): sm = pd.period_range(a, '2026-08', freq='M'); two(f'L-037 {k} {pd.Period(a)+1} 起', sm, sec, P.reindex(sm).to_numpy(), .001, '2026-09-30')
vw = kf49_blocks()['vw']; names = list(vw.columns); D = kf('49_Industry_Portfolios', True)[names]; sd = vw.rolling(36, min_periods=36).std(ddof=1)
R = np.nan_to_num(np.column_stack([mk] + [on_calendar(D[c], M.d) - .0015 / 12 / nd for c in names])); sm = pd.period_range('1933-12', '1972-11', freq='M'); W = np.zeros((len(sm), 50)); W[:, 0] = .7
for i, m in enumerate(sm):
    v = sd.loc[m].dropna().sort_values(kind='stable').index[:10]; W[i, [1 + names.index(c) for c in v]] = .03
two('L-026 P2 1934–1972', sm, R, W, .001, '1972-12-31')
