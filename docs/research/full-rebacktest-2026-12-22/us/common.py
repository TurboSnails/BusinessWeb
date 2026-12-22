"""市场面板、信号函数、统一报告。"""
from data import *
from engine import *
from macro import Macro, EXPO, NAMES, CHOICES
import json, os
HERE = Path(__file__).resolve().parent
PRIV = Path('/private/tmp/bwrb/series'); PRIV.mkdir(exist_ok=True)

class Mkt:
    def __init__(s):
        s.p = gspc(); s.d = s.p.index; s.tr = spx_tr_returns()[0].fillna(0.0); s.cash = cash_returns(s.d)
        s.m = s.d.to_period('M'); s.first = {}
        for i, m in enumerate(s.m): s.first.setdefault(m, i)
        s.eq = s.tr.to_numpy()[:, None]; s.c = s.cash.to_numpy()
    def day(s, m, n=1): return s.first[m] + n - 1          # 该月第 n 个交易日的序号
    def end(s, date): return int(s.d.searchsorted(pd.Timestamp(date), side='right') - 1)

# ---------- 信号 ----------
def refill_signals(p):
    """L-074 / L-078：P 恐慌、D 深跌、F 消退、T 趋势，月末判定。"""
    m = p.index.to_period('M'); sig = np.log(p / p.shift(1)).rolling(20).std(ddof=1) * 252 ** .5 * 100
    ma = sig.groupby(m).mean(); pr = ma.rolling(120, min_periods=60).apply(lambda w: (w <= w[-1]).mean(), raw=True)
    dd = (p / p.rolling(252).max() - 1).groupby(m).min(); last = p.groupby(m).last()
    P = pr.rolling(6).max() >= .90; Dd = dd.rolling(6).min() <= -.15
    F = sig.groupby(m).last() <= .6 * sig.groupby(m).max().rolling(6).max()
    T = last >= last.rolling(10).mean()
    return pd.DataFrame(dict(P=P, D=Dd, F=F, T=T, S=P & Dd & F & T))

def refill_months(sg, months, sustain=True, lag=0):
    """收益月 t 是否回补：S 在 t−6…t−1 出现过，且（续持）T(t−1)。"""
    out = []
    for t in months:
        t = t - lag; ok = any(bool(sg.S.get(t - k, False)) for k in range(1, 7))
        out.append(ok and (bool(sg['T'].get(t - 1, False)) or not sustain))
    return np.array(out)

def mf_daily(M, fee=.015):
    """管理期货：RF + k·TSMOM − 费用；k 只用 t−1 及以前的因子月值。月值均摊到当月交易日。"""
    ts = aqr_tsmom(); sd = ts.rolling(60, min_periods=24).std(ddof=1) * 12 ** .5
    k = (0.10 / sd).clip(upper=3).shift(1); x = (k * ts - fee / 12).dropna()
    n = pd.Series(1, M.d).groupby(M.m).transform('sum').to_numpy()
    xs = x.reindex(M.m).to_numpy(); return np.where(np.isfinite(xs), (1 + np.nan_to_num(xs)) ** (1 / n) - 1 + M.c, np.nan)

def top3(score, cols):
    """每行取前 3，同值按代码序；返回 0/1÷3 权重。"""
    o = sorted(range(len(cols)), key=lambda i: cols[i]); W = np.zeros(score.shape)
    for r in range(len(score)):
        s = score[r]; pick = sorted(o, key=lambda i: -s[i])[:3]; W[r, pick] = 1 / 3
    return W

def mom_s1(R): return ((1 + R).shift(1).rolling(11).apply(np.prod, raw=True) - 1)           # t−11…t−1
def mom_s2(R): return sum((1 + R).rolling(n).apply(np.prod, raw=True) - 1 for n in (3, 6, 12)) / 3

# ---------- 报告 ----------
CRISES = {'2008': ('2007-07-01', '2009-12-31'), '2020': ('2020-01-01', '2020-12-31'), '2022': ('2022-01-01', '2022-12-31'),
          '1929': ('1929-08-01', '1933-12-31'), '1973': ('1973-01-01', '1975-12-31'), '1987': ('1987-07-01', '1988-12-31'), '2000': ('2000-01-01', '2003-12-31'), '2025': ('2025-01-01', '2025-12-31')}

def bears(nav, d, th=.20):
    """基准跌幅 ≥ 20% 的各段：前高日 → 最低日。"""
    out = []; pk = 0; lo = 0
    for i in range(1, len(nav) + 1):
        if i == len(nav) or nav[i] >= nav[pk]:
            if nav[lo] / nav[pk] - 1 <= -th: out.append((pk, lo))
            pk = lo = min(i, len(nav) - 1)
        elif nav[i] < nav[lo]: lo = i
    return out

def cmp(s, b, d, c=None):
    a, z = stats(s, d, c), stats(b, d, c); return {'cagr': a['cagr'], 'mdd': a['mdd'], 'bench_cagr': z['cagr'], 'bench_mdd': z['mdd'], **judge(a, z)}

def splice(nav_s, nav_b, d, drop):
    """去掉 (i,j] 这些天后拼接；年数按剩余天数折算。"""
    rs, rb = nav_s[1:] / nav_s[:-1], nav_b[1:] / nav_b[:-1]; keep = np.ones(len(rs), bool); keep[drop[0]:drop[1]] = False
    s, b = np.cumprod(np.r_[1, rs[keep]]), np.cumprod(np.r_[1, rb[keep]])
    y = ((d[-1] - d[0]).days - (d[drop[1]] - d[drop[0]]).days) / 365.25
    a = dict(cagr=s[-1] ** (1 / y) - 1, mdd=mdd(s)); z = dict(cagr=b[-1] ** (1 / y) - 1, mdd=mdd(b)); return {**a, **judge(a, z)}

def report(id, name, d, s, b, cash, bench='标普 500 全收益', freq='D', alts=(), same=None, cost2=None, delay=None, placebo=None, weight=None,
           exposure=None, turnover=None, notes='', extra=None, private=False, seg_extra=(), nboot=2000):
    d = pd.DatetimeIndex(d); S, B = stats(s, d, cash), stats(b, d, cash); n = len(d)
    out = dict(id=id, name=name, window=[str(d[0].date()), str(d[-1].date())], freq=freq, strategy=S, benchmark=dict(name=bench, **B))
    out['alt_benchmarks'] = [dict(name=k, **stats(v, d, cash), **judge(S, stats(v, d, cash))) for k, v in alts]
    out['same_exposure'] = None if same is None else {**stats(same, d, cash), **judge(S, stats(same, d, cash))}
    out.update(judge(S, B)); cr = {}
    for k, (a, z) in CRISES.items():
        i, j = d.searchsorted(pd.Timestamp(a)), d.searchsorted(pd.Timestamp(z), side='right') - 1
        if d[0] <= pd.Timestamp(a) + pd.Timedelta('45D') and j - i > 60: cr[k] = dict(strategy_mdd=mdd(s[i:j + 1]), benchmark_mdd=mdd(b[i:j + 1]))
    cr['2015cn'] = None; out['crisis'] = cr
    mid = d.searchsorted(d[0] + (d[-1] - d[0]) / 2); sg = {}
    for k, i, j in [('first_half', 0, mid), ('second_half', mid, n - 1)] + [(y, max(d.searchsorted(pd.Timestamp(y[:4] + '-01-01')) - 1, 0), n - 1) for y in ('2015+', '2020+', '2023+') + tuple(seg_extra)]:
        if j - i > 200: sg[k] = {**cmp(s[i:j + 1], b[i:j + 1], d[i:j + 1]), 'from': str(d[i].date())}
    out['segments'] = sg; rb = {}
    rb['cost2x'] = None if cost2 is None else cmp(cost2, b, d); rb['delay_1'] = None if delay is None else cmp(delay, b, d)
    bs = bears(b, d); ls = np.log(s) - np.log(b)
    if bs:
        w = max(bs, key=lambda x: ls[x[1]] - ls[x[0]]); rb['drop_best_crisis'] = {**splice(s, b, d, w), 'dropped': [str(d[w[0]].date()), str(d[w[1]].date())]}
        x8 = [x for x in bs if d[x[0]].year == 2007]
        if x8: rb['drop_2008'] = splice(s, b, d, x8[0])
    out['robust'] = rb; score = out['d_cagr'] - out['d_mdd']
    out['placebo_p'] = None; out['placebo_n'] = 0
    if placebo is not None:
        z = np.array([placebo_score(v, b, d) for v in placebo]); out['placebo_n'] = len(z); out['placebo_p'] = float((1 + (z >= score - 1e-12).sum()) / (1 + len(z)))
    ppy = (n - 1) / ((d[-1] - d[0]).days / 365.25)
    out['boot_p_pass'], out['boot_dcagr_q05_50_95'] = boot(s[1:] / s[:-1] - 1, b[1:] / b[:-1] - 1, ppy, block=126, n=nboot)
    out['avg_exposure'] = exposure; out['turnover_per_year'] = turnover; out['notes'] = notes
    if extra: out['extra'] = extra
    f = (PRIV if private else HERE / 'series') / f"{id.replace('/', '_')}.csv"
    pd.DataFrame(dict(date=d.strftime('%Y-%m-%d'), strategy=s, benchmark=b, weight=np.nan if weight is None else weight)).to_csv(f, index=False, float_format='%.8g')
    print(f"{id:24s} {out['window'][0]}–{out['window'][1]}  {S['cagr']*100:6.2f}% /{S['mdd']*100:7.2f}%   基准 {B['cagr']*100:6.2f}% /{B['mdd']*100:7.2f}%  d {out['d_cagr']*100:+.2f} {out['d_mdd']*100:+.2f} {'达标' if out['pass'] else '不达标'}  p={out['placebo_p'] if out['placebo_p'] is None else round(out['placebo_p'],3)} boot={out['boot_p_pass']:.2f}", flush=True)
    return out

def placebo_score(s, b, d):
    y = (d[-1] - d[0]).days / 365.25; g = lambda v: (v[-1] / v[0]) ** (1 / y) - 1
    return g(s) - g(b) - (abs(mdd(s)) - abs(mdd(b)))

def shifts(book, W, step=1):
    K = len(W); return (book.run(np.roll(W, k, axis=0)) for k in range(1, K, step))

def monthly(M, id, name, sig_months, W, end, rate, cash_rate=0.0, R=None, nth=1, bench=None, alts=None, W_delay=None, eqcol=0, plac=True, private=False, only_change=False, **kw):
    """月频规则通用流程：信号月 m → m+1 月第 nth 个交易日收盘成交。W 第 k 行 = sig_months[k] 定的目标。"""
    W = np.asarray(W, float); W = W[:, None] if W.ndim == 1 else W; R = M.eq if R is None else R
    ex = np.array([M.day(m + 1, nth) for m in sig_months]); e = M.end(end); ok = ex <= e; ex, W = ex[ok], W[ok]
    if only_change: keep = np.r_[True, (np.diff(W, axis=0) != 0).any(1)]; ex, W = ex[keep], W[keep]
    bk = Book(M.d, R, M.c, ex, e, rate, cash_rate); s = bk.run(W); expo = float(bk.exposure.mean()); turn = bk.turn; day_w = np.r_[W[0].sum(), bk.exposure]
    yrs = (bk.index[-1] - bk.index[0]).days / 365.25; b = np.cumprod(np.r_[1, 1 + M.eq[bk.a + 1:e + 1, 0]]) if bench is None else bench(bk)
    c2 = bk.run(W, 2.0); Wd = np.vstack([W[:1], W[:-1]]) if W_delay is None else np.asarray(W_delay, float).reshape(len(ok), -1)[ok]; dl = bk.run(Wd)
    one = Book(M.d, M.eq, M.c, ex, e, .0005); eqw = float((bk.exposure).mean()) if eqcol == 0 else float(eqcol(bk, W))
    same = one.run(np.full(len(ex), min(eqw, 1.0)))
    return report(id, name, bk.index, s, b, bk.cx, same=same, cost2=c2, delay=dl, placebo=shifts(bk, W) if plac else None, weight=day_w,
                  exposure=expo, turnover=turn / yrs, alts=alts(bk) if alts else (), private=private, **kw), s, b, bk
