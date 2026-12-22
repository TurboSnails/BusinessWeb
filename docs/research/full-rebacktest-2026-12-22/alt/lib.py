"""alt worker 共用：净值、指标、判定、安慰剂、自助法。独立编写，不引用任何旧实现。

约定：所有序列都是「区间收益」，r[i] 作用于 dates[i-1] -> dates[i]；dates[0] 是起点（净值 1）。
因此 len(dates) = len(r) + 1。权重 w[i] 是产生 r[i] 的那段区间内的持仓比例。
"""
from __future__ import annotations
import json, math, os, sys
import numpy as np
import pandas as pd

ROOT = '/Users/hassan/WorkSpace/workspace/gupiaoWS/BusinessWeb/'
RES = ROOT + 'docs/research/'
HERE = RES + 'full-rebacktest-2026-12-22/alt/'
OUT = '/private/tmp/bwrb/alt/out/'
END = '2026-11-30'
CRISES = {'2008': ('2007-10-01', '2009-06-30'), '2015cn': ('2015-06-01', '2016-02-29'),
          '2020': ('2020-01-01', '2020-06-30'), '2022': ('2021-12-01', '2022-12-31')}


def nav_of(r):
    return np.concatenate([[1.0], np.cumprod(1.0 + np.asarray(r, float))])


def mdd(nav):
    nav = np.asarray(nav, float)
    return float((nav / np.maximum.accumulate(nav) - 1).min())


def years(d0, d1):
    return (pd.Timestamp(d1) - pd.Timestamp(d0)).days / 365.25


def month_end_mask(dates):
    """每个日历月最后一个观测；起点总是保留。"""
    p = pd.DatetimeIndex(dates).to_period('M')
    m = np.r_[p[1:] != p[:-1], True]
    m[0] = True
    return m


def stats(dates, r, cash):
    dates = pd.DatetimeIndex(dates); r = np.asarray(r, float); cash = np.asarray(cash, float)
    n = nav_of(r); y = years(dates[0], dates[-1]); ppy = len(r) / y
    ex = r - cash; sd = r.std(ddof=1)
    return dict(cagr=float(n[-1] ** (1 / y) - 1), mdd=mdd(n), mdd_monthly=mdd(n[month_end_mask(dates)]),
                vol=float(sd * math.sqrt(ppy)),
                sharpe=float(ex.mean() / ex.std(ddof=1) * math.sqrt(ppy)) if ex.std(ddof=1) > 0 else None)


def judge(s, b):
    dc = s['cagr'] - b['cagr']; dm = abs(s['mdd']) - abs(b['mdd'])
    return dict(d_cagr=dc, d_mdd=dm, **{'pass': bool(dc > dm and dc >= -0.01)})


def cut(dates, arrs, a, b):
    """截取 [a, b] 内的区间：起点 = a 当天或之后的首个观测（若 a 在首日之前用首日）。"""
    dates = pd.DatetimeIndex(dates)
    i0 = int(np.searchsorted(dates, pd.Timestamp(a), 'left')) if a else 0
    i1 = int(np.searchsorted(dates, pd.Timestamp(b), 'right')) - 1 if b else len(dates) - 1
    return dates[i0:i1 + 1], [np.asarray(x)[i0:i1] for x in arrs]


def seg(dates, s, b, c, a, z, minlen=12):
    d, (s1, b1, c1) = cut(dates, [s, b, c], a, z)
    if len(d) < minlen + 1:
        return None
    x = stats(d, s1, c1); y = stats(d, b1, c1)
    return dict(window=[str(d[0].date()), str(d[-1].date())], cagr=x['cagr'], mdd=x['mdd'],
                bench_cagr=y['cagr'], bench_mdd=y['mdd'], **judge(x, y))


def before(a):
    """段起点用 a 前一个观测（即 a 当天的收益计入该段）。"""
    return a


def crisis(dates, s, b):
    out = {}
    for k, (a, z) in CRISES.items():
        dd = pd.DatetimeIndex(dates)
        if dd[0] > pd.Timestamp(a) + pd.Timedelta(days=45) or dd[-1] < pd.Timestamp(z) - pd.Timedelta(days=45):
            out[k] = None; continue
        d, (s1, b1) = cut(dates, [s, b], a, z)
        out[k] = dict(strategy_mdd=mdd(nav_of(s1)), benchmark_mdd=mdd(nav_of(b1)))
    return out


def episodes(bnav, depth):
    """基准从前高到再创新高前最低点、跌幅 >= depth 的段，返回 (peak_i, trough_i)。"""
    out = []; pk = 0; tr = 0
    for i in range(1, len(bnav)):
        if bnav[i] >= bnav[pk]:
            if bnav[tr] / bnav[pk] - 1 <= -depth: out.append((pk, tr))
            pk = i; tr = i
        elif bnav[i] < bnav[tr] or tr == pk:
            tr = i
    if bnav[tr] / bnav[pk] - 1 <= -depth: out.append((pk, tr))
    return out


def drop_best(dates, s, b, c, depth=0.20):
    s, b, c = map(np.asarray, (s, b, c))
    bn = nav_of(b)
    ep = []
    for dp in (depth, 0.10):
        ep = episodes(bn, dp)
        if ep: break
    if not ep: return None
    ls, lb = np.log1p(s), np.log1p(b)
    gain = [ls[p:t].sum() - lb[p:t].sum() for p, t in ep]
    k = int(np.argmax(gain)); p, t = ep[k]
    keep = np.ones(len(s), bool); keep[p:t] = False
    d = pd.DatetimeIndex(dates)
    yrs = years(d[0], d[-1]) - years(d[p], d[t])
    def st(r):
        n = nav_of(r[keep]); return dict(cagr=float(n[-1] ** (1 / yrs) - 1), mdd=mdd(n))
    x, y = st(s), st(b)
    return dict(removed=[str(d[p].date()), str(d[t].date())], cagr=x['cagr'], mdd=x['mdd'],
                bench_cagr=y['cagr'], bench_mdd=y['mdd'], **judge(x, y))


def boot(s, b, yrs, block, n=2000, seed=20261222):
    """配对循环块自助。返回两条判定都满足的比例。"""
    rng = np.random.default_rng(seed); T = len(s); s = np.asarray(s); b = np.asarray(b)
    k = math.ceil(T / block); ok = 0; done = 0
    ls, lb = np.log1p(s), np.log1p(b)
    while done < n:
        m = min(200, n - done)
        st = rng.integers(0, T, (m, k))
        idx = ((st[:, :, None] + np.arange(block)) % T).reshape(m, -1)[:, :T]
        res = []
        for L in (ls, lb):
            c = np.cumsum(L[idx], 1); c = np.concatenate([np.zeros((m, 1)), c], 1)
            dd = np.expm1((c - np.maximum.accumulate(c, 1)).min(1)); res.append((np.expm1(c[:, -1] / yrs), -dd))
        dc = res[0][0] - res[1][0]; dm = res[0][1] - res[1][1]
        ok += int(((dc > dm) & (dc >= -0.01)).sum()); done += m
    return ok / n


def timing_path(w, r, c, cost, w_prev=0.0):
    """择时净收益：w[i] 为区间 i 的股票权重（区间内持有，区间末漂移）；
    换手按漂移后的实际权重计，成本在区间起点（调仓时）扣。"""
    w = np.asarray(w, float); r = np.asarray(r, float); c = np.asarray(c, float)
    out = np.empty(len(w)); to = np.empty(len(w)); cur = w_prev
    for i in range(len(w)):
        # 只在目标变化时调仓，否则任其漂移由 rebalance=True 控制；0/1 仓位无漂移差别
        t = abs(w[i] - cur); to[i] = t
        g = w[i] * (1 + r[i]) + (1 - w[i]) * (1 + c[i])
        out[i] = (1 - cost * t) * g - 1
        cur = w[i] * (1 + r[i]) / g if g > 0 else 0.0
    return out, to


def shift_placebo(w, r, c, cost, b, dates, n=2000, seed=20261222, min_shift=None, path=timing_path):
    """目标权重循环平移；得分 = d_cagr - d_mdd；单侧 p。平移次数不足 n 时用全部不同平移。"""
    T = len(w); yrs = years(dates[0], dates[-1]); w = np.asarray(w, float)
    lo = min_shift or 1
    allk = np.arange(lo, T - lo + 1)
    ks = allk if len(allk) <= n else np.random.default_rng(seed).choice(allk, n, replace=False)
    bn = nav_of(b); bc = bn[-1] ** (1 / yrs) - 1; bm = -mdd(bn)
    def score(ww):
        x = nav_of(path(ww, r, c, cost)[0]); return (x[-1] ** (1 / yrs) - 1 - bc) - (-mdd(x) - bm)
    s0 = score(w); hit = sum(score(np.roll(w, int(k))) >= s0 - 1e-12 for k in ks)
    return (1 + hit) / (len(ks) + 1), len(ks)


def const_mix(w, r, c):
    return w * np.asarray(r) + (1 - w) * np.asarray(c)


def same_mdd(s, b, c, dates):
    """把基准配现金的恒定仓位（每日免费调回）调到与策略相同的最大回撤，看策略多出多少年化。仓位事后才知道，只作参考；上限 100%（不借钱）。"""
    y = years(dates[0], dates[-1]); f = lambda w: nav_of(w * b + (1 - w) * c); t = mdd(nav_of(s)); lo, hi = 0.0, 1.0
    if mdd(f(1.0)) >= t: hi = lo = 1.0
    for _ in range(40):
        m = (lo + hi) / 2
        if mdd(f(m)) < t: hi = m
        else: lo = m
    n = f(lo); g = n[-1] ** (1 / y) - 1
    return dict(weight=lo, cagr=float(g), mdd=mdd(n), extra_cagr=float(nav_of(s)[-1] ** (1 / y) - 1 - g), capped=lo == 1.0)


def report(id, name, dates, s, b, cash, bench_name, freq='D', weight=None, alts=None, cost2x=None, delay=None,
           placebo=None, block=None, turnover=None, notes='', depth=0.20, series_dir=None, half=None, extra=None,
           same=None):
    """组装契约要求的字段。alts: {name: r}；cost2x / delay: 净收益序列（与 b 同长）。"""
    dates = pd.DatetimeIndex(dates); s = np.asarray(s, float); b = np.asarray(b, float); cash = np.asarray(cash, float)
    assert len(dates) == len(s) + 1 == len(b) + 1 == len(cash) + 1, (len(dates), len(s), len(b), len(cash))
    assert np.isfinite(s).all() and np.isfinite(b).all() and dates.is_monotonic_increasing and dates[-1] <= pd.Timestamp(END)
    S = stats(dates, s, cash); B = stats(dates, b, cash)
    w = np.ones(len(s)) if weight is None else np.asarray(weight, float)
    aw = float(w.mean())
    y = years(dates[0], dates[-1]); block = block or max(2, round(len(s) / y / 2))
    mid = half or str((dates[0] + (dates[-1] - dates[0]) / 2).date())
    def rob(x):
        if x is None: return None
        st = stats(dates, x, cash); return dict(cagr=st['cagr'], mdd=st['mdd'], **judge(st, B))
    sm = const_mix(aw, b, cash) if same is None else same
    SM = stats(dates, sm, cash)
    o = dict(id=id, name=name, window=[str(dates[0].date()), str(dates[-1].date())], freq=freq, strategy=S,
             benchmark=dict(B, name=bench_name),
             alt_benchmarks=[dict(stats(dates, v, cash), name=k, **{('vs_' + kk): vv for kk, vv in judge(S, stats(dates, v, cash)).items()})
                             for k, v in (alts or {}).items()],
             same_exposure=dict(SM, weight=aw, **{('vs_' + k): v for k, v in judge(S, SM).items()}), **judge(S, B),
             same_mdd=same_mdd(s, b, cash, dates),
             crisis=crisis(dates, s, b),
             segments={'first_half': seg(dates, s, b, cash, None, mid), 'second_half': seg(dates, s, b, cash, mid, None),
                       **{k: seg(dates, s, b, cash, a, None) for k, a in
                          (('2015+', '2014-12-31'), ('2020+', '2019-12-31'), ('2023+', '2022-12-31'))}},
             robust=dict(cost2x=rob(cost2x), delay_1=rob(delay), drop_best_crisis=drop_best(dates, s, b, cash, depth)),
             placebo_p=placebo, boot_p_pass=boot(s, b, y, block), avg_exposure=aw,
             turnover_per_year=turnover, notes=notes)
    if extra: o['extra'] = extra
    d = series_dir or HERE + 'series/'
    fn = d + id.replace('/', '_') + '.csv'
    pd.DataFrame(dict(date=dates.strftime('%Y-%m-%d'), strategy=nav_of(s), benchmark=nav_of(b),
                      weight=np.r_[np.nan, w])).to_csv(fn, index=False, float_format='%.8g')
    print(f"{id:24s} {o['window']} C {S['cagr']:7.2%}/{S['mdd']:7.2%} S{S['sharpe']:.2f} | B {B['cagr']:7.2%}/{B['mdd']:7.2%} | d {o['d_cagr']:+.2%}/{o['d_mdd']:+.2%} {'PASS' if o['pass'] else 'fail'} p={placebo} boot={o['boot_p_pass']:.2f}", flush=True)
    return o


def save(part, items):
    json.dump(items, open(OUT + part + '.json', 'w'), ensure_ascii=False, indent=1)


def drift_path(tw, reb, r, c, cost, w_prev=0.0):
    """目标权重 tw 只在 reb[i] 为真的区间起点调到位，其余时间随价格漂移。cost 可以是常数或逐日数组。返回 (净收益, 换手, 实际权重)。"""
    n = len(r); out = np.empty(n); to = np.zeros(n); act = np.empty(n); cur = w_prev; cv = np.broadcast_to(np.asarray(cost, float), (n,))
    for i in range(n):
        k = 0.0
        if reb[i]: k = abs(tw[i] - cur); cur = tw[i]
        to[i] = k; act[i] = cur; g = cur * (1 + r[i]) + (1 - cur) * (1 + c[i])
        out[i] = (1 - cv[i] * k) * g - 1; cur = cur * (1 + r[i]) / g if g > 0 else 0.0
    return out, to, act


def month_placebo(m, mid, reb, r, c, cost, b, dates):
    """月度目标序列 m（mid[i] = 区间 i 属于第几个持有月）循环平移全部 k；返回单侧 p、平移数。"""
    yrs = years(dates[0], dates[-1]); bn = nav_of(b); bc = bn[-1] ** (1 / yrs) - 1; bm = -mdd(bn); m = np.asarray(m, float)
    def score(x):
        z = nav_of(drift_path(x[mid], reb, r, c, cost)[0]); return (z[-1] ** (1 / yrs) - 1 - bc) - (-mdd(z) - bm)
    s0 = score(m); ks = range(1, len(m)); hit = sum(score(np.roll(m, k)) >= s0 - 1e-12 for k in ks)
    return (1 + hit) / len(m), len(m) - 1
