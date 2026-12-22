"""L-037 板块轮动 S1/S2（KF 11 行业 + 9 只 SPDR）、L-026 P2 防守倾斜。"""
import sys; from pathlib import Path; sys.path.insert(0, str(Path(__file__).resolve().parent))
from common import *
M = Mkt(); out = []
fk = kf('F-F_Research_Data_Factors', True); mk = on_calendar(fk['Mkt-RF'] + fk['RF'], M.d).fillna(0).to_numpy()
nd = pd.Series(1, M.d).groupby(M.m).transform('sum').to_numpy()
K = kf('12_Industry_Portfolios', True).drop(columns='Other'); Km = kf('12_Industry_Portfolios', False).drop(columns='Other'); cols = list(K.columns)
sec = np.nan_to_num(np.column_stack([on_calendar(K[c], M.d) for c in cols]) - .001 / 12 / nd[:, None])
sm = pd.period_range('1927-12', '2026-09', freq='M'); END = '2026-10-30'
def al(R, n, rate):
    def f(bk): return [('等权持有全部板块', Book(M.d, R, M.c, bk.ex, bk.end, rate).run(np.full((len(bk.ex), n), 1 / n))), ('Ken French 全市场', np.cumprod(np.r_[1, 1 + mk[bk.a + 1:bk.end + 1]]))]
    return f
for id, nm, f in (('L-037/S1', '板块轮动 S1（12−1 月动量前 3）', mom_s1), ('L-037/S2', '板块轮动 S2（3/6/12 月动量前 3）', mom_s2)):
    P = pd.DataFrame(top3(f(Km).fillna(-9).to_numpy(), cols), Km.index)
    for a, tg in (('1927-12', ''), ('1973-01', '-1973')):
        s_ = pd.period_range(a, '2026-09', freq='M')
        out.append(monthly(M, id + tg, nm + ('（1973 起）' if tg else ''), s_, P.reindex(s_), END, .001, R=sec, alts=al(sec, 11, .001), W_delay=P.reindex(s_ - 1).to_numpy(), seg_extra=('1973+', '1988+', '2000+', '2011+'), notes='KF 行业不可直接买；单边 0.10% + 0.1%/年（原规则）')[0])
S9 = ['XLB', 'XLE', 'XLF', 'XLI', 'XLK', 'XLP', 'XLU', 'XLV', 'XLY']; X = {c: yahoo(c)['adj'] for c in S9}
Xm = pd.DataFrame({c: X[c].groupby(X[c].index.to_period('M')).last().pct_change() for c in S9}).iloc[1:]; sec9 = np.nan_to_num(np.column_stack([on_calendar(X[c].pct_change(), M.d) for c in S9]))
s9 = pd.period_range('1999-12', '2026-10', freq='M')
for id, nm, f in (('L-037/S1-ETF', '板块轮动 S1（9 只 SPDR）', mom_s1), ('L-037/S2-ETF', '板块轮动 S2（9 只 SPDR）', mom_s2)):
    P = pd.DataFrame(top3(f(Xm).fillna(-9).to_numpy(), S9), Xm.index)
    out.append(monthly(M, id, nm, s9, P.reindex(s9), '2026-11-30', .0005, R=sec9, alts=al(sec9, 9, .0005), W_delay=np.vstack([P.reindex(s9[:1]), P.reindex(s9[:-1])]), seg_extra=('2011+',), notes='复权价，单边 0.05%')[0])
# ---------- P2 ----------
b = kf49_blocks(); vw = b['vw']; KD = kf('49_Industry_Portfolios', True)[list(vw.columns)]; names = list(vw.columns); n = 49
sd = vw.rolling(36, min_periods=36).std(ddof=1); o = sorted(range(n), key=lambda i: names[i]); L = np.zeros(sd.shape)
for r in range(len(sd)):
    v = sd.iloc[r].to_numpy(); ok = [i for i in o if np.isfinite(v[i])]; L[r, sorted(ok, key=lambda i: v[i])[:10]] = .1
L = pd.DataFrame(L, sd.index)
ind = np.nan_to_num(np.column_stack([on_calendar(KD[c], M.d) for c in names]) - .0015 / 12 / nd[:, None])
cap = (b['firms'] * b['size']).shift(1).where(vw.notna()); m49 = (vw * cap).sum(1) / cap.sum(1); mkm = (1 + pd.Series(mk, M.d)).groupby(M.m).prod() - 1; j = pd.concat([m49, mkm], axis=1).loc['1934':'2026-09']
chk = dict(corr=float(j.corr().iloc[0, 1]), cagr_49w=float((1 + j[0]).prod() ** (12 / len(j)) - 1), cagr_kf_mkt=float((1 + j[1]).prod() ** (12 / len(j)) - 1)); print('  49 行业加权 vs KF 市场', chk)
tilt = lambda s_: np.column_stack([np.full(len(s_), .7), .3 * L.reindex(s_).to_numpy()])
for id, nm, a, e, core, bn in (('L-026/P2', '防守倾斜 P2：70% 全市场 + 30% 低波 10 行业', '1933-12', END, mk, None), ('L-026/P2-prereg', 'P2 预注册窗口 1934–1972', '1933-12', '1972-12-29', mk, None), ('L-026/P2-1973', 'P2（1973 起）', '1973-01', END, mk, None), ('L-026/P2-SPX1973', 'P2：70% 标普 500 + 30% 低波 10 行业（1973 起）', '1973-01', END, M.eq[:, 0], None)):
    s_ = pd.period_range(a, '2026-09', freq='M'); R = np.column_stack([core, ind]); cr = core
    out.append(monthly(M, id, nm, s_, tilt(s_), e, .001, R=R, W_delay=tilt(s_ - 1), alts=lambda bk: [('全市场 M（KF）', np.cumprod(np.r_[1, 1 + mk[bk.a + 1:bk.end + 1]]))], seg_extra=('1973+', '2012+') if a < '1973' else ('2012+',), notes='单边 0.10%，低波腿 0.15%/年；安慰剂 = 低波入选名单整体平移', extra=dict(mkt_check=chk))[0])
sp, lv = yahoo('SPY')['adj'], yahoo('SPLV')['adj']; R = np.nan_to_num(np.column_stack([on_calendar(x.pct_change(), M.d) for x in (sp, lv)])); s_ = pd.period_range('2011-05', '2026-10', freq='M')
out.append(monthly(M, 'L-026/P2-ETF', 'P2 实盘：70% SPY + 30% SPLV', s_, np.tile([.7, .3], (len(s_), 1)), '2026-11-30', .0005, R=R, plac=False, alts=lambda bk: [('SPY', np.cumprod(np.r_[1, 1 + R[bk.a + 1:bk.end + 1, 0]]))], notes='复权价')[0])
json.dump(out, open('/private/tmp/bwrb/us/part_c.json', 'w'), ensure_ascii=False, indent=1)
