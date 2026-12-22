"""L-007 宏观攻守 v2.2 档位：从原始宏观序列逐月计算。只依据 RULES-v22.md。
opts 用于敏感性；默认值是主口径，写在 CHOICES 里，结果出来之前定。"""
from data import *
import glob

CHOICES = dict(
    pct='le',            # 十年百分位 = 最近 120 个月（含当月）里 ≤ 当月值的占比
    pce_lag=2,           # 2000-08 前核心 PCE：月末只用 m−2（2000-08 后 22% 的月份 m−1 到月末仍未发布，取保守）
    claims_lag=5,        # 2009-05 前初请：周六截止，次周四公布 = 5 天
    claims_win=52,       # 「一年低点」= 最近 52 周（含当周）4 周均值的最低
    nfci_lag=5,          # NFCI：周五截止，次周三公布 = 5 天
    rates_lag=0,         # 利率月均值：当月值（次月首个营业日前后可得，成交在第 3 个交易日）
    nfci='revised',      # revised=现行版；realtime=2011-05 / 2013-01 起用 ALFRED 当时版本；none=不用 NFCI
    rate10y3m='disc',    # 3 个月国库券用贴现率 TB3MS；bey=换成债券等价收益率
    price_ma=10)
W = dict(growth=.35, credit=.30, money=.20, infl=.15)
EXPO = np.array([.30, .50, .70, .85, 1.00])       # 0 防守 … 4 进攻
NAMES = ['防守', '偏防守', '中性', '偏进攻', '进攻']

def _nfci_vint():
    out = {}
    for s in ('NFCI', 'NFCICREDIT'):
        d = {}
        for f in sorted(glob.glob(str(RAW / 'vint' / f'batch_{s}_*.csv'))):
            t = pd.read_csv(f, index_col=0, parse_dates=True)
            for c in t.columns: d[pd.Timestamp(c.rsplit('_', 1)[1])] = pd.to_numeric(t[c], errors='coerce').dropna()
        out[s] = d
    return out

class Macro:
    def __init__(self):
        self.v = {n: vintages(n) for n in ('PAYEMS', 'INDPRO', 'AWHMAN', 'PCEPILFE', 'IC4WSA')}
        self.f = {n: fred(n) for n in ('AAA', 'BAA', 'FEDFUNDS', 'GS10', 'TB3MS', 'SAHMREALTIME', 'PCEPILFE', 'IC4WSA', 'NFCI', 'NFCICREDIT')}
        for n in ('AAA', 'BAA', 'FEDFUNDS', 'GS10', 'TB3MS', 'SAHMREALTIME', 'PCEPILFE'):
            self.f[n].index = self.f[n].index.to_period('M')
        p = gspc(); self.P = p.groupby(p.index.to_period('M')).mean()
        self.nv = _nfci_vint()
        self.first_emp = {}                        # 就业报告（含失业率 → 萨姆规则）每个观测月的首次发布日
        for d, s in self.v['PAYEMS']: self.first_emp.setdefault(s.index[-1], d)

    def asof(self, n, e):
        c = [s for d, s in self.v[n] if d <= e]
        return c[-1] if c else None

    def readings(self, m, o):
        e = m.to_timestamp('M').normalize(); R = {}; f = self.f
        # 增长
        obs = max((k for k, d in self.first_emp.items() if d <= e))
        sa = f['SAHMREALTIME'].loc[:obs]; R['sahm'] = sa.iloc[-1] if len(sa) else np.nan
        ic = self.asof('IC4WSA', e)
        if ic is None: ic = f['IC4WSA'].loc[:e - pd.Timedelta(days=o['claims_lag'])]
        ic = ic.iloc[-o['claims_win']:]; R['claims'] = (ic.iloc[-1] / ic.min() - 1) * 100 if len(ic) >= 40 else np.nan
        s = self.asof('PAYEMS', e); g = s.reindex(pd.period_range(s.index[-1] - 3, s.index[-1], freq='M'))
        R['payems'] = ((g.iloc[-1] / g.iloc[0]) ** (1 / 3) - 1) * 100
        s = self.asof('INDPRO', e); R['indpro'] = ((s.iloc[-1] / s.get(s.index[-1] - 6, np.nan)) ** 2 - 1) * 100
        s = self.asof('AWHMAN', e); R['hours'] = s.iloc[-1] - s.get(s.index[-1] - 6, np.nan)
        # 信用
        L = m - o['rates_lag']; sp = (f['BAA'] - f['AAA']).round(4)
        w = sp.loc[L - 119:L]; x = w.iloc[-1]
        R['sprPct'] = ((w <= x).mean() if o['pct'] == 'le' else (w < x).mean()) * 100
        R['spr6'] = round(x - sp[L - 6], 4)
        def nf(n):
            if o['nfci'] == 'none': return (np.nan, np.nan)
            z = f[n].loc[:e - pd.Timedelta(days=o['nfci_lag'])]
            if o['nfci'] == 'realtime' and e in self.nv[n]: z = self.nv[n][e]
            return (z.iloc[-1], round(z.iloc[-1] - z.iloc[-14], 4))
        R['nfciC'], R['nfciC13'] = nf('NFCICREDIT'); R['nfci'], R['nfci13'] = nf('NFCI')
        # 货币
        ff = f['FEDFUNDS']; R['ff12'] = round(ff[L] - ff[L - 12], 4); R['ff6'] = round(ff[L] - ff[L - 6], 4)
        tb = f['TB3MS']
        if o['rate10y3m'] == 'bey': d = tb / 100; tb = 100 * 365 * d / (360 - 91 * d)
        cu = (f['GS10'] - tb).round(4); R['curve'] = cu[L]; R['cu12'] = cu.loc[L - 11:L].min(); R['cu24'] = cu.loc[L - 23:L].min()
        # 通胀
        s = self.asof('PCEPILFE', e)
        if s is None or len(s) < 13 or (s.index[-1] - 12) not in s.index:
            s = f['PCEPILFE'].loc[:m - o['pce_lag']] if s is None else pd.concat([f['PCEPILFE'].loc[:s.index[0] - 1] * (s.iloc[0] / f['PCEPILFE'][s.index[0]]), s])
        k = s.index[-1]; R['pce12'] = (s.iloc[-1] / s[k - 12] - 1) * 100; R['pce6'] = ((s.iloc[-1] / s[k - 6]) ** 2 - 1) * 100
        R['real'] = ff[L] - R['pce12']
        R['P'] = self.P[m]; R['MA'] = self.P.loc[m - o['price_ma'] + 1:m].mean()
        return {k: (round(float(v), 9) if v == v else np.nan) for k, v in R.items()}

    @staticmethod
    def score(r):
        def pick(x, *c):                           # 依次检查 −2、−1、+1
            if any(v != v for v in x): return np.nan
            return next((s for ok, s in c if ok), 0)
        g = r; S = {}
        S['growth'] = [pick([g['sahm']], (g['sahm'] >= .5, -2), (g['sahm'] >= .3, -1), (g['sahm'] < .2, 1)),
                       pick([g['claims']], (g['claims'] >= 30, -2), (g['claims'] >= 15, -1), (g['claims'] <= 5, 1)),
                       pick([g['payems']], (g['payems'] < 0, -2), (g['payems'] < .05, -1), (g['payems'] > .12, 1)),
                       pick([g['indpro']], (g['indpro'] < -2, -1), (g['indpro'] > 2, 1)),
                       pick([g['hours']], (g['hours'] <= -.5, -1), (g['hours'] >= .3, 1))]
        S['credit'] = [pick([g['sprPct']], (g['sprPct'] >= 90, -2), (g['sprPct'] >= 75, -1), (g['sprPct'] <= 35, 1)),
                       pick([g['spr6']], (g['spr6'] >= .4, -2), (g['spr6'] >= .2, -1), (g['spr6'] <= -.15, 1)),
                       pick([g['nfciC']], (g['nfciC'] > .75, -2), (g['nfciC'] > .25 or g['nfciC13'] >= .25, -1), (g['nfciC'] < -.5 and g['nfciC13'] <= 0, 1))]
        S['money'] = [pick([g['ff12']], (g['ff12'] >= 3, -2), (g['ff12'] >= 1.5, -1), (g['ff6'] <= -.5, 1)),
                      pick([g['curve']], (g['curve'] < 0 or g['cu12'] < 0, -1), (g['curve'] > 1 and g['cu24'] >= 0, 1)),
                      pick([g['nfci']], (g['nfci'] > 0, -2), (g['nfci'] > -.3 and g['nfci13'] > .15, -1), (g['nfci'] < -.4 and g['nfci13'] <= 0, 1)),
                      pick([g['real']], (g['real'] > 2, -1), (g['real'] < 0, 1))]
        S['infl'] = [pick([g['pce12']], (g['pce12'] >= 4 and g['pce6'] >= g['pce12'], -2),
                          (g['pce6'] >= 3.5 or (g['pce12'] >= 3 and g['pce6'] - g['pce12'] > .3), -1), (g['pce6'] <= 2.5 and g['pce6'] <= g['pce12'], 1))]
        return S

    def tier(self, m, **kw):
        o = {**CHOICES, **kw}; r = self.readings(m, o); S = self.score(r); P = {}
        for k, v in S.items():
            ok = [x for x in v if x == x]; P[k] = np.mean(ok) if len(ok) * 2 >= len(v) and ok else np.nan
        out = {**r, **{f's_{k}': v for k, v in P.items()}, 'scores': str({k: v for k, v in S.items()})}
        if P['growth'] != P['growth'] or P['credit'] != P['credit']: return {**out, 'tier': np.nan}
        ok = {k: v for k, v in P.items() if v == v}
        R = round(sum(W[k] * v for k, v in ok.items()) / sum(W[k] for k in ok), 9)
        base = 4 if R >= .5 else 3 if R >= .15 else 2 if R > -.25 else 1 if R > -.75 else 0
        t = base; cap = []
        if P['growth'] <= -1.25 and P['credit'] <= -.75: cap.append(0)
        if P['credit'] <= -1.25: cap.append(1)
        if S['growth'][0] == -2: cap.append(1)
        if S['infl'][0] == -2 and P['money'] <= -1: cap.append(2)
        t = min([t] + cap); after = t
        below = r['P'] < r['MA']
        if below: t = max(t - 1, 0)
        fix = (not kw.get('no_repair')) and t <= 1 and not below and r['spr6'] < .2 and (o['nfci'] == 'none' or (r['nfciC13'] == r['nfciC13'] and r['nfciC13'] <= 0))
        if fix: t += 1
        return {**out, 'R': R, 'base': base, 'afterCap': after, 'below': below, 'repair': fix, 'tier': t}

    def run(self, a='1973-01', b='2026-11', **kw):
        ix = pd.period_range(a, b, freq='M')
        return pd.DataFrame([self.tier(m, **kw) for m in ix], index=ix)

if __name__ == '__main__':
    M = Macro(); t = M.run(); t['name'] = [NAMES[int(x)] if x == x else '' for x in t['tier']]
    t.to_csv(Path(__file__).parent / 'series/v22-tiers.csv', float_format='%.6g')
    print(t['tier'].isna().sum(), t['name'].value_counts().to_dict(), 'changes', (t.tier.diff() != 0).sum() - 1)
    print(t.isna().sum()[lambda s: s > 0])
    print(t.loc['2025-06':, ['sahm', 'claims', 'payems', 'indpro', 'hours', 'sprPct', 'spr6', 'nfciC', 'nfci', 'pce12', 'pce6', 'R', 'name']].round(2).to_string())
