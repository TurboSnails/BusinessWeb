"""质询美股重写：自己写的逐日引擎复核 R2、R1（1973 起）、K2、K2 用 SPDR、S1 用 SPDR、v2.2。不 import us/ 的代码。
输入：美股组下载的原始行情（/private/tmp/bwrb/us/raw）、us/series/v22-tiers.csv 的档位（manager 已核对）、本地 AQR 文件。含 AQR 的净值只写 /private/tmp/bwrb/audit/us/。"""
import json, zipfile, sys, warnings; warnings.filterwarnings('ignore')
from pathlib import Path
import numpy as np, pandas as pd
A = Path(__file__).resolve().parents[1]; REPO = A.parents[3]; RAW = Path('/private/tmp/bwrb/us/raw'); OUT = Path('/private/tmp/bwrb/audit/us'); CUT = pd.Timestamp('2026-11-30')
def yh(n, k='adj'):
    r = json.load(open(RAW / f'y_{n}.json'))['chart']['result'][0]; t = (pd.to_datetime(r['timestamp'], unit='s', utc=True).tz_convert('America/New_York')).normalize().tz_localize(None)
    v = r['indicators']['adjclose'][0]['adjclose'] if k == 'adj' else r['indicators']['quote'][0][k]; s = pd.Series(v, t, dtype=float).dropna(); return s[~s.index.duplicated(keep='last')].loc[:CUT]
def fred(n): s = pd.read_csv(RAW / f'fred_{n}.csv', index_col=0, parse_dates=True).iloc[:, 0]; return pd.to_numeric(s, errors='coerce').dropna().loc[:CUT]
px = yh('GSPC', 'close').loc['1950':]; D = px.index; MO = D.to_period('M'); tr = yh('SP500TR', 'close').reindex(D).pct_change()
sh = pd.read_csv(REPO / 'data-raw/sp500-backtest/shiller.csv'); dv = pd.Series(sh.D.astype(float).values, pd.PeriodIndex(sh.date.astype(str).str[:7], freq='M')).ffill()
cnt = pd.Series(1, D).groupby(MO).transform('sum'); old = px.pct_change() + dv.reindex(MO).ffill().values / 12 / cnt / px.shift(1); SP = tr.where(tr.notna(), old).fillna(0).values
gap = np.r_[0, np.diff(D.values).astype('timedelta64[D]').astype(int)]; tb = fred('DTB3') / 100; y = tb.reindex(tb.index.union(D)).ffill().shift(1).reindex(D).fillna(0).values; CASH = (1 - y * 91 / 360) ** (-gap / 91) - 1
FIRST = {}; [FIRST.setdefault(m, i) for i, m in enumerate(MO)]
T = pd.read_csv(A.parent / 'us/series/v22-tiers.csv', index_col=0).tier; TIER = pd.Series(np.array([.3, .5, .7, .85, 1.])[T.astype(int)], pd.PeriodIndex(T.index, freq='M'))
P = pd.Period
# 谷底回补信号（L-074 定义，自己写）
ret = np.log(px / px.shift(1)); vol = ret.rolling(20).std() * 252 ** .5; g = lambda s, f: getattr(s.groupby(MO), f)(); rv = g(vol, 'mean').dropna()
pan = pd.Series([(rv.iloc[max(0, i - 119):i + 1] <= rv.iloc[i]).mean() if i >= 59 else 0 for i in range(len(rv))], rv.index); last = g(px, 'last'); low = g(px / px.rolling(252, min_periods=1).max() - 1, 'min'); hi = g(vol, 'max'); end = g(vol, 'last')
TR = last >= last.rolling(10).mean(); SIG = (pan.rolling(6).max() >= .9) & (low.rolling(6).min() <= -.15) & (end <= .6 * hi.rolling(6).max()) & TR; SIG = SIG.reindex(last.index).fillna(False).astype(bool)
def refill(t, S=None, sustain=True): S = SIG if S is None else S; return any(S.get(t - k, False) for k in range(1, 7)) and (bool(TR[t - 1]) or not sustain)
def aqr(fee=.015):
    f = pd.read_excel(REPO / 'data-raw/managed-futures/raw/aqr-Time-Series-Momentum-Factors-Monthly.xlsx', sheet_name='TSMOM Factors', header=17); f = f.iloc[:, :2].dropna(); m = pd.PeriodIndex(pd.to_datetime(f.iloc[:, 0]), freq='M'); x = f.iloc[:, 1].astype(float).values; o = {}
    for i in range(24, len(x)): o[m[i]] = min(3, .1 / (np.std(x[max(0, i - 60):i], ddof=1) * 12 ** .5)) * x[i] - fee / 12
    n = cnt.values; return np.array([(1 + o[q]) ** (1 / n[i]) - 1 + CASH[i] if q in o else np.nan for i, q in enumerate(MO)])
def onD(s): return s.reindex(s.index.union(D)).ffill().reindex(D).pct_change().fillna(0).values
MF = aqr(); LIVE = np.where(D >= '2021-01-01', (onD(yh('DBMF')) + onD(yh('KMLM'))) / 2, MF)
def run(first, lastday, target, R, fee, cashfee, nth=1):
    """target(持有月 t) → 各资产权重；每月第 nth 个交易日收盘调到位；按漂移后成交额收费，首次建仓不收。"""
    R = np.column_stack(R); fee = np.asarray(fee, float); e = D.searchsorted(pd.Timestamp(lastday), side='right') - 1; i = FIRST[P(first)] + nth - 1; w = np.array(target(P(first)), float); c = 1 - w.sum(); v = 1.0; nav = [1.0]; i0 = i
    for i in range(i0 + 1, e + 1):
        w = w * (1 + np.nan_to_num(R[i])); c *= 1 + CASH[i]; v = w.sum() + c
        if i == FIRST[MO[i]] + nth - 1:
            q = np.array(target(MO[i]), float); cost = (np.abs(q - w / v) * fee).sum() + abs(1 - q.sum() - c / v) * cashfee; v *= 1 - cost; w = q * v; c = (1 - q.sum()) * v
        nav.append(v)
    return pd.Series(nav, D[i0:e + 1])
def st(s): n = s.values; z = (s.index[-1] - s.index[0]).days / 365.25; return 100 * ((n[-1] / n[0]) ** (1 / z) - 1), 100 * (n / np.maximum.accumulate(n) - 1).min()
def bench(s): a, b = D.get_loc(s.index[0]), D.get_loc(s.index[-1]); return pd.Series(np.cumprod(np.r_[1, 1 + SP[a + 1:b + 1]]), s.index)
def mom(M): return {t: list(np.argsort(-((1 + M).shift(1).rolling(11).apply(np.prod, raw=True)).loc[t].fillna(-9).values, kind='stable')[:3]) for t in M.index}
eq = lambda t: TIER[t - 1]; er = lambda t: 1. if refill(t) else TIER[t - 1]; ern = lambda t: 1. if refill(t, sustain=False) else TIER[t - 1]; pair = lambda f: (lambda t: [f(t), min(.15, 1 - f(t))])
def kf(daily):
    z = zipfile.ZipFile(RAW / f'kf_12_Industry_Portfolios{"_daily" if daily else ""}.zip'); L = z.read(z.namelist()[0]).decode('latin1').splitlines(); k = 8 if daily else 6; r = []; h = None
    for i, l in enumerate(L):
        q = [x.strip() for x in l.split(',')]
        if q[0].isdigit() and len(q[0]) == k: h = h or [x.strip() for x in L[i - 1].split(',')][1:]; r.append(q)
        elif h: break
    d = pd.DataFrame([[float(x) / 100 for x in q[1:]] for q in r], columns=h).drop(columns='Other'); d.index = pd.to_datetime([q[0] for q in r]) if daily else pd.PeriodIndex([q[0][:4] + '-' + q[0][4:] for q in r], freq='M'); return d.where(d > -.99)
X = ['XLB', 'XLE', 'XLF', 'XLI', 'XLK', 'XLP', 'XLU', 'XLV', 'XLY']
def build():
    N = {}; N['R2'] = run('1987-01', '2026-05-29', pair(er), [SP, MF], [.0005] * 2, .0005); N['E1'] = run('1987-01', '2026-05-29', pair(eq), [SP, MF], [.0005] * 2, .0005); N['B'] = run('1987-01', '2026-05-29', lambda t: [eq(t)], [SP], [.0005], .0005)
    N['R2去续持'] = run('1987-01', '2026-05-29', pair(ern), [SP, MF], [.0005] * 2, .0005); N['R1-1973'] = run('1973-02', '2026-11-30', lambda t: [er(t)], [SP], [.0005], .0005); N['v2.2'] = run('1973-02', '2026-11-30', lambda t: [eq(t)], [SP], [.001], 0, 3)
    kd, km = kf(True), kf(False); pk = mom(km); S = [onD((1 + kd[c].fillna(0)).cumprod()) - .001 / 12 / cnt.values for c in kd]; e = lambda t, n, W: [W / 3 if j in PK[t - 1] else 0. for j in range(n)]
    PK = pk; N['K2'] = run('1987-01', '2026-05-29', lambda t: e(t, 11, eq(t)) + [min(.15, 1 - eq(t))], S + [MF], [.001] * 11 + [.0005], .0005)
    xs = {c: yh(c) for c in X}; xm = pd.DataFrame({c: s.groupby(s.index.to_period('M')).last().pct_change() for c, s in xs.items()}).iloc[1:]; PK = mom(xm); XR = [onD(s) for s in xs.values()]
    N['K2-SPDR'] = run('2000-01', '2026-11-30', lambda t: e(t, 9, eq(t)) + [min(.15, 1 - eq(t))], XR + [LIVE], [.0005] * 10, .0005); N['S1-SPDR'] = run('2000-01', '2026-11-30', lambda t: e(t, 9, 1.), XR, [.0005] * 9, 0); return N
if __name__ == '__main__':
    N = build(); US = {e['id']: e for e in json.load(open(A.parent / 'us/results.json'))}; ID = dict(zip(N, ['L-078/R2', 'L-078/E1', 'L-078/B', 'L-078/R2-nosustain', 'L-078/R1-1973', 'L-007/v2.2', 'L-077/K2', 'L-077/K2-ETF', 'L-037/S1-ETF']))
    for k, s in N.items():
        a, b, u = st(s), st(bench(s)), US[ID[k]]; j = a[0] - b[0], abs(a[1]) - abs(b[1]); print(f"{k:10s} 我 {a[0]:.2f}/{a[1]:.2f}  标普 {b[0]:.2f}/{b[1]:.2f}  差 {j[0]:+.2f}/{j[1]:+.2f} {'过' if j[0] > j[1] and j[0] >= -1 else '不过'} | us {100*u['strategy']['cagr']:.2f}/{100*u['strategy']['mdd']:.2f}"); s.to_csv(OUT / f'{k}.csv')
