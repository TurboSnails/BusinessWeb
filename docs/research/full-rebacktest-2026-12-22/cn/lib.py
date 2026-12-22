"""A 股独立重算：读数、净值引擎、统计。只读冻结输入，不引用任何旧实现。"""
import gzip, json, os, math
import numpy as np, pandas as pd
pd.set_option('future.no_silent_downcasting', True)

HERE = os.path.dirname(os.path.abspath(__file__))
RES = os.path.dirname(os.path.dirname(HERE))
REPO = os.path.dirname(os.path.dirname(RES))
CUTOFF = '2026-11-30'          # 硬截止；12 月起的前推数据在读入时就丢掉
CUT = [CUTOFF]                 # 自查时可改小，检查有没有用到未来数据
ANN = 244                      # 波动、夏普的年化交易日数
CASH = 0.015
C_ETF = 0.001

_cache = {}
def jload(path):
    p = path if path.startswith('/') else f'{RES}/{path}'
    if p not in _cache:
        op = gzip.open if p.endswith('.gz') else open
        with op(p, 'rt', encoding='utf-8') as f: _cache[p] = json.load(f)
    return _cache[p]

def ser(rows, col=1):
    s = pd.Series([r[col] for r in rows], index=pd.to_datetime([r[0] for r in rows]), dtype=float).dropna()
    s = s[~s.index.duplicated(keep='last')].sort_index()
    return s[s.index <= pd.Timestamp(CUT[0])]

FAKE = pd.to_datetime(['2004-01-01', '2008-01-01', '2012-01-01', '2016-01-01', '2020-01-01', '2024-01-01', '2018-06-18'])
def clean(s): return s[~s.index.isin(FAKE)]

def idx(code):
    """指数日收盘。300/922/H 系列来自中证官网快照。"""
    if code in ('H00300', 'H00905', 'H00922', 'H20269'):
        return clean(ser(jload('shibor-rotation-cn-2026-12-14/inputs.json.gz')[f'csi_{code}']))
    if code in ('000300', '000922', 'H11025'):
        return clean(ser(jload('etf-rotation-cn-2026-11-30/inputs.json.gz')[f'csi_{code}']))
    if code in ('399606', '000012', 'au9999'):
        return clean(ser(jload('etf-rotation-cn-2026-11-30/inputs.json.gz')[f'em_{code}']))
    v = jload('etf-volume-2026-11-25/inputs.json')
    a = clean(ser(v['targets'][code]['rows']))
    t = clean(ser(jload('etf-timing-lowvol-2026-11-29/inputs-extra.json')['tail']['series'][code]))
    c = a.index.intersection(t.index)
    assert np.allclose(a[c], t[c], rtol=1e-9), code      # 重叠日必须逐日相同
    s = pd.concat([a, t[~t.index.isin(a.index)]]).sort_index()
    return s[s.index >= pd.Timestamp('2004-12-31')]

IDX15 = ['H00300', 'H00905', 'H00852', 'H00016', 'H00922'] + [f'H00{n}' for n in range(986, 996)]

# ---------------- ETF：不复权价 + 事件，自己复权 ----------------
def etf_events(code):
    raw = jload('etf-adjust-audit-2026-11-30/inputs-raw.json.gz')
    if code in raw['fhsp']:
        f = raw['fhsp'][code]
        return ([(d['ex'], d['per10'] / 10) for d in f['dividends']],
                [(s['date'], float(s['ratio'].split(':')[1])) for s in f['splits']])
    e = jload(f'{HERE}/inputs-extra-etf.json.gz')['events_html'][code]
    return [tuple(x) for x in e['div']], [tuple(x) for x in e['split']]

def etf(code):
    """返回 DataFrame：O、C 不复权；on = 前收到今开的总回报因子，id = 今开到今收；P = 自己复权的收盘（首日 = 1）。"""
    raw = jload('etf-adjust-audit-2026-11-30/inputs-raw.json.gz')['kline']
    rows = raw[f'{code}_fqt0'] if f'{code}_fqt0' in raw else jload(f'{HERE}/inputs-extra-etf.json.gz')['kline'][code]
    d = pd.DataFrame({'O': ser(rows, 1), 'C': ser(rows, 2)})
    m = np.ones(len(d)); D = np.zeros(len(d)); ix = d.index
    div, spl = etf_events(code)
    for day, k in spl:
        t = pd.Timestamp(day); i0 = ix.searchsorted(t)
        if t < ix[0] or i0 >= len(ix): continue
        c = [i for i in range(max(i0, 1), min(i0 + 6, len(ix)))]
        if not c: continue
        i = min(c, key=lambda i: abs(math.log(d.O.iloc[i] * k / d.C.iloc[i - 1])))
        m[i] *= k
    for day, x in div:
        t = pd.Timestamp(day)
        if t <= ix[0] or t > ix[-1]: continue
        D[ix.searchsorted(t)] += x
    pc = d.C.shift(1)
    d['m'], d['D'] = m, D
    d['on'] = ((d.O * m + D) / pc).fillna(1.0)
    d['id'] = d.C / d.O
    f = d.on * d.id; f.iloc[0] = 1.0
    d['P'] = f.cumprod()
    return d

# ---------------- 信号 ----------------
def macd(close):
    c = np.asarray(close, float); a, b = c[0], c[0]; dea = 0.0
    dif = np.zeros(len(c)); de = np.zeros(len(c))
    for i, x in enumerate(c):
        if i: a += (x - a) * 2 / 13; b += (x - b) * 2 / 27
        dif[i] = a - b; dea += 0.2 * (dif[i] - dea); de[i] = dea
    g = np.zeros(len(c), bool); k = g.copy()
    g[1:] = (dif[:-1] <= de[:-1]) & (dif[1:] > de[1:])
    k[1:] = (dif[:-1] >= de[:-1]) & (dif[1:] < de[1:])
    return g, k, dif, de

def bull():
    a, b = idx('000300'), idx('000922')
    r = (a / b).dropna()          # 只在两者都有值的日期上算
    ma = r.rolling(20).mean()
    return (r > ma)[ma.notna()], r, ma

def hold_state(P, bull_s, warm=120, mode='next', delay=0):
    """返回 pos[t] = 第 t 根成交之后的持仓。mode='next'：买卖都在信号的下一根成交；
    mode='old'：买入下一根、死叉当根收盘卖出（当根刚买入则下一根卖）。delay = 再晚几根。"""
    g, k, *_ = macd(P.values)
    bl = bull_s.reindex(P.index).ffill().fillna(False).astype(bool).values
    n = len(P); pos = np.zeros(n, int); sc = np.zeros(n, bool); h = 0; q = {}
    for t in range(n):
        bought = False
        if t in q:
            new = q.pop(t); bought = new == 1 and h == 0; h = new
        busy = len(q) > 0
        if t >= warm and not busy:
            if h == 0 and g[t] and bl[t]: q[t + 1 + delay] = 1
            elif h == 1 and k[t]:
                if mode == 'old' and not bought: h = 0
                else: q[t + 1 + delay] = 0
        elif t >= warm and busy and delay:      # 晚一天成交时，挂单期间出现反向信号：以最后的信号为准
            tgt = list(q.values())[0]
            if tgt == 1 and k[t]: q.clear()
            elif tgt == 0 and g[t] and bl[t]: q.clear()
        pos[t] = h
        if mode == 'old' and k[t] and not bought and h == 0 and t and pos[t - 1] == 1 and t >= warm: sc[t] = True
    out = pd.DataFrame({'pos': pos, 'sc': sc}, index=P.index); return out if mode == 'old' else out.pos

# ---------------- 净值引擎 ----------------
def cash_leg(dates, prev, rate):
    """每个交易日承担的现金收益因子 − 1（按日历天数）。"""
    d = np.r_[(dates[0] - prev).days, np.diff(dates.values).astype('timedelta64[D]').astype(int)]
    return (1 + rate) ** (d / 365.25) - 1

def sub_open(p, on, id_, cash, c):
    """单一标的 0/1 仓位、开盘成交。p[...,t] = 当日开盘成交后的仓位；窗口前为空仓。返回逐日因子。"""
    q = np.concatenate([np.zeros(p.shape[:-1] + (1,)), p[..., :-1]], -1)
    return (1 + q * (on - 1) + (1 - q) * cash) * (1 - c * np.abs(p - q)) * (1 + p * (id_ - 1))

def sub_open_sellclose(p, sc, on, id_, cash, c):
    """旧假设：开盘买、死叉当日收盘卖（sc 标记的日子卖在收盘），其余同 sub_open。"""
    q = np.r_[0.0, p[:-1]]; po = np.where(sc, q, p)
    return (1 + q * (on - 1) + (1 - q) * cash) * (1 - c * np.abs(po - q)) * (1 + po * (id_ - 1)) * (1 - c * np.abs(p - po))

def sub_close(p, r, cash, c, p0=0.0):
    """单一标的 0/1 仓位、收盘成交。p[...,t] = 当日收盘成交后的仓位；p0 = 窗口前一日收盘后的仓位（计建仓费）。"""
    q = np.concatenate([np.full(p.shape[:-1] + (1,), p0), p[..., :-1]], -1)
    f = (1 + q * r + (1 - q) * cash) * (1 - c * np.abs(p - q))
    f[..., 0] *= 1 - c * p0
    return f

def port(W, R, cash, c, trade=None, w0=None, fee=None):
    """多资产、收盘成交、按漂移后实际成交额收费。
    W[(K,)T,A]：每日收盘后的目标权重；trade[(K,)T]：当日是否调仓（None = 每天）；w0 = 起点（前一日收盘）目标，计建仓费。
    返回 (逐日因子, 收盘后权重, 每日单边成交额)。"""
    W = np.asarray(W, float); one = W.ndim == 2
    if one: W = W[None]
    K, T, A = W.shape
    tr = np.ones((K, T), bool) if trade is None else np.broadcast_to(np.asarray(trade), (K, T))
    w = np.zeros((K, A)) if w0 is None else np.broadcast_to(np.asarray(w0, float), (K, A)).copy()
    F = np.zeros((K, T)); X = np.zeros((K, T, A)) if K <= 4 else None; TO = np.zeros((K, T))
    init = c * np.abs(w).sum(1)
    for t in range(T):
        g = R[t] if fee is None else R[t] - fee
        a = w * (1 + g); cs = (1 - w.sum(1)) * (1 + cash[t]); v = a.sum(1) + cs
        d = a / v[:, None]
        to = np.where(tr[:, t], np.abs(W[:, t] - d).sum(1), 0.0)
        w = np.where(tr[:, t][:, None], W[:, t], d)
        F[:, t] = v * (1 - c * to); TO[:, t] = to
        if t == 0: F[:, 0] *= 1 - init
        if X is not None: X[:, t] = w
    return (F[0], X[0], TO[0]) if one else (F, X, TO)

# ---------------- 统计 ----------------
def mdd(nav): return float((nav / np.maximum.accumulate(nav, -1) - 1).min(-1)) if nav.ndim == 1 else (nav / np.maximum.accumulate(nav, -1) - 1).min(-1)
def nav_of(f): return np.concatenate([np.ones(f.shape[:-1] + (1,)), np.cumprod(f, -1)], -1)

def stats(f, dates, prev, rf=CASH):
    n = nav_of(np.asarray(f, float)); y = (dates[-1] - prev).days / 365.25
    ms = pd.Series(n, index=pd.DatetimeIndex([prev]).append(dates)).groupby(lambda d: (d.year, d.month)).last().values
    r = np.asarray(f) - 1; sd = r.std(ddof=1)
    return {'cagr': float(n[-1] ** (1 / y) - 1), 'mdd': mdd(n), 'mdd_monthly': mdd(np.r_[1.0, ms]),
            'vol': float(sd * ANN ** .5), 'sharpe': float((r.mean() - rf / ANN) / sd * ANN ** .5) if sd > 0 else None}

def cmp2(fs, fb, dates, prev):
    s, b = stats(fs, dates, prev), stats(fb, dates, prev)
    dc = s['cagr'] - b['cagr']; dm = abs(s['mdd']) - abs(b['mdd'])
    return {'cagr': s['cagr'], 'mdd': s['mdd'], 'b_cagr': b['cagr'], 'b_mdd': b['mdd'], 'd_cagr': dc, 'd_mdd': dm,
            'pass': bool(dc > dm and dc >= -0.01)}

CRISES = {'2008': ('2007-10-16', '2008-11-04'), '2015cn': ('2015-06-08', '2016-01-28'), '2018cn': ('2018-01-24', '2019-01-03'),
          '2020': ('2020-01-13', '2020-03-23'), '2022': ('2021-12-13', '2022-10-31'), '2021_24cn': ('2021-02-10', '2024-02-02')}
def crisis(fs, fb, dates, prev):
    o = {}
    for k, (a, b) in CRISES.items():
        m = (dates > a) & (dates <= b)
        ok = prev <= pd.Timestamp(a) and dates[-1] >= pd.Timestamp(b)
        o[k] = {'strategy_mdd': mdd(nav_of(fs[m])), 'benchmark_mdd': mdd(nav_of(fb[m]))} if ok else None
    return o

def segments(fs, fb, dates, prev):
    h = len(dates) // 2; o = {}
    allp = pd.DatetimeIndex([prev]).append(dates)
    def seg(m0, m1): return cmp2(fs[m0:m1], fb[m0:m1], dates[m0:m1], allp[m0])
    o['first_half'], o['second_half'] = seg(0, h), seg(h, len(dates))
    for k in ('2015', '2020', '2023'):
        i = dates.searchsorted(pd.Timestamp(f'{k}-01-01'))
        o[k + '+'] = seg(i, len(dates)) if (i > 0 or prev.year == int(k) - 1) and len(dates) - i > 200 else None
    return o

def drop_best(fs, fb, dates, prev):
    """基准每一段 ≥20% 的峰谷，删去策略相对基准贡献最大的一段后重算。年数按剩余交易日占比缩短。"""
    n = nav_of(fb); L = len(n); ep = []; i = 0
    while i < L - 1:
        j = i + 1
        while j < L and n[j] < n[i]: j += 1
        if j > i + 1:
            tr = i + int(np.argmin(n[i:j]))
            if n[tr] / n[i] - 1 <= -0.20: ep.append((i, tr))
        i = j if j > i else i + 1
    if not ep: return None
    c = [np.log(fs[a:b]).sum() - np.log(fb[a:b]).sum() for a, b in ep]
    a, b = ep[int(np.argmax(c))]
    keep = np.ones(L - 1, bool); keep[a:b] = False
    allp = pd.DatetimeIndex([prev]).append(dates); yrs = ((dates[-1] - prev).days - (allp[b] - allp[a]).days) / 365.25
    r = {}
    for k, f in (('', fs), ('b_', fb)):
        v = nav_of(f[keep]); r[k + 'cagr'] = float(v[-1] ** (1 / yrs) - 1); r[k + 'mdd'] = mdd(v)
    dc = r['cagr'] - r['b_cagr']; dm = abs(r['mdd']) - abs(r['b_mdd'])
    return {**r, 'd_cagr': dc, 'd_mdd': dm, 'pass': bool(dc > dm and dc >= -.01), 'dropped': [str(allp[a].date()), str(allp[b].date())], 'n_episodes': len(ep)}

def boot(fs, fb, dates, prev, B=2000, L=122, seed=20261222):
    n = len(fs); rng = np.random.default_rng(seed); nb = math.ceil(n / L); y = (dates[-1] - prev).days / 365.25
    ls, lb = np.log(fs), np.log(fb); ok = 0
    for i in range(0, B, 250):
        st = rng.integers(0, n, (250, nb)); ix = ((st[:, :, None] + np.arange(L)) % n).reshape(250, -1)[:, :n]
        q = []
        for l in (ls, lb):
            v = np.concatenate([np.zeros((250, 1)), np.cumsum(l[ix], 1)], 1)
            q += [np.exp(v[:, -1] / y) - 1, -(np.exp(v - np.maximum.accumulate(v, 1)) - 1).min(1)]
        dc, dm = q[0] - q[2], q[1] - q[3]; ok += int(((dc > dm) & (dc >= -.01)).sum())
    return ok / B

def shifts(n, k=1200, lo=21):
    a = np.arange(lo, n - lo); return a if len(a) <= k else np.unique(np.linspace(lo, n - lo - 1, k).round().astype(int))

def placebo(F0, FK, fb, dates, prev):
    """得分 = d_cagr − d_mdd；基准固定，只比较平移后的信号。"""
    y = (dates[-1] - prev).days / 365.25
    def sc(f): v = nav_of(f); return v[..., -1] ** (1 / y) - 1 + mdd(v)
    s0, sk = sc(F0), sc(FK)
    return float((1 + (sk >= s0 - 1e-15).sum()) / (1 + len(sk))), int(len(sk))

def same_exposure(w, R, cash, dates, prev, W0=True):
    """把每个资产的平均仓位固定下来、每日调回、不计成本。w[T,A] = 当日承担收益的平均权重。"""
    k = np.asarray(w).mean(0); f = 1 + (R * k).sum(1) + (1 - k.sum()) * cash
    return f, k

def window(ix, a, b=CUTOFF):
    """[a, b] 内的交易日与前一交易日。"""
    m = (ix >= pd.Timestamp(a)) & (ix <= pd.Timestamp(b)); d = ix[m]; i = ix.get_loc(d[0])
    return d, ix[i - 1]

def entry(id_, name, dates, prev, fs, fb, bname, alt=None, same=None, w=None, to_per_year=None,
          cost2x=None, delay1=None, plac=None, notes='', extra=None, save=True, freq='D', dropb=True):
    fs, fb = np.asarray(fs, float), np.asarray(fb, float); m = cmp2(fs, fb, dates, prev)
    e = {'id': id_, 'name': name, 'window': [str(prev.date()), str(dates[-1].date())], 'freq': freq,
         'strategy': stats(fs, dates, prev), 'benchmark': {**stats(fb, dates, prev), 'name': bname},
         'alt_benchmarks': [{**stats(f, dates, prev), 'name': n, **{k: v for k, v in cmp2(fs, f, dates, prev).items() if k in ('d_cagr', 'd_mdd', 'pass')}} for n, f in (alt or {}).items()],
         'same_exposure': None if same is None else {**stats(same, dates, prev), **{k: v for k, v in cmp2(fs, same, dates, prev).items() if k in ('d_cagr', 'd_mdd', 'pass')}},
         'd_cagr': m['d_cagr'], 'd_mdd': m['d_mdd'], 'pass': m['pass'],
         'crisis': crisis(fs, fb, dates, prev), 'segments': segments(fs, fb, dates, prev),
         'robust': {'cost2x': None if cost2x is None else cmp2(cost2x, fb, dates, prev), 'delay_1': None if delay1 is None else cmp2(delay1, fb, dates, prev),
                    'drop_best_crisis': drop_best(fs, fb, dates, prev) if dropb else None},
         'placebo_p': None if plac is None else plac[0], 'placebo_n': None if plac is None else plac[1],
         'boot_p_pass': boot(fs, fb, dates, prev), 'avg_exposure': None if w is None else float(np.mean(w)), 'turnover_per_year': to_per_year, 'notes': notes, **(extra or {})}
    if save:
        d = pd.DatetimeIndex([prev]).append(dates)
        pd.DataFrame({'date': d.strftime('%Y-%m-%d'), 'strategy': nav_of(fs).round(8), 'benchmark': nav_of(fb).round(8),
                      'weight': np.r_[np.nan, np.asarray(w if w is not None else np.ones(len(dates)))].round(6)}).to_csv(f"{HERE}/series/{id_.replace('/', '_')}.csv", index=False)
    print(f"{id_:26s} {e['window'][0]}~{e['window'][1]} S {m['cagr']:7.2%}/{m['mdd']:7.2%} B {m['b_cagr']:7.2%}/{m['b_mdd']:7.2%} d {m['d_cagr']:+.2%}/{m['d_mdd']:+.2%} pass={m['pass']} plac={e['placebo_p']} boot={e['boot_p_pass']}", flush=True)
    return e
