#!/usr/bin/env python3
"""L-119 美银临界压力信号（CSS）复刻与回测。口径见同目录 SPEC.md（计算前写定）。

用法：research-py/.venv/bin/python -I docs/research/bofa-css-2026-12-01/run.py
输入：data-raw/bofa-css/raw/（只留本机，来源与校验值见 data-raw/bofa-css/SOURCES.md）
输出：results.json、signals.csv（复刻每日读数）
"""
import csv
import datetime as dt
import hashlib
import json
from pathlib import Path
from zoneinfo import ZoneInfo

import numpy as np
import pandas as pd

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
RAW = ROOT / 'data-raw/bofa-css/raw'
RNG = np.random.default_rng(20261201)
NPERM = 10_000
COST = 0.0005


# ---------- 读原始数据 ----------
def yahoo(name, field='close'):
    r = json.loads((RAW / f'yahoo_{name}.json').read_text())['chart']['result'][0]
    tz = ZoneInfo(r['meta'].get('exchangeTimezoneName') or 'America/New_York')
    ind = r['indicators']
    vals = ind['adjclose'][0]['adjclose'] if field == 'adj' else ind['quote'][0]['close']
    out = {}
    for t, v in zip(r['timestamp'], vals):
        if v is None:
            continue
        d = dt.datetime.fromtimestamp(t, tz).date()
        if d.weekday() >= 5:
            continue
        out[pd.Timestamp(d)] = float(v)
    s = pd.Series(out).sort_index()
    return s[~s.index.duplicated(keep='last')]


def fred(sid):
    rows = {}
    with (RAW / f'fred_{sid}.csv').open() as f:
        r = csv.reader(f)
        next(r)
        for d, v in r:
            if v not in ('', '.'):
                rows[pd.Timestamp(d)] = float(v)
    return pd.Series(rows).sort_index()


def cboe(name, col='CLOSE'):
    df = pd.read_csv(RAW / f'cboe_{name}_history.csv')
    df.index = pd.to_datetime(df['DATE'], format='%m/%d/%Y')
    c = col if col in df.columns else df.columns[-1]
    return df[c].astype(float).sort_index()


def rvol(px):
    """21 日已实现波动（年化 %），在自身交易日上算"""
    r = np.log(px).diff()
    return r.rolling(21, min_periods=21).std() * np.sqrt(252) * 100


acwi = yahoo('892400-USD-STRD')
acwi = acwi[acwi.index >= '1988-01-04']
AX = acwi.index

vix = cboe('vix')
comp = {}
comp['R1 VIX'] = vix
comp['R2 日经已实现波动'] = rvol(yahoo('N225'))
comp['R3 恒指已实现波动'] = rvol(yahoo('HSI'))
comp['R4 富时已实现波动'] = rvol(yahoo('FTSE'))
comp['R5 DAX已实现波动'] = rvol(yahoo('GDAXI'))
comp['R6 美债10年利率波动'] = (fred('DGS10').diff() * 100).rolling(21, min_periods=21).std()
comp['R7 美元日元波动'] = rvol(fred('DEXJPUS'))
comp['R8 欧元美元波动'] = rvol(fred('DEXUSEU'))
comp['R9 英镑美元波动'] = rvol(fred('DEXUSUK'))
wti = fred('DCOILWTICO')
comp['R10 原油波动'] = rvol(wti[wti > 0])
comp['R11 黄金波动'] = rvol(yahoo('GCF'))
comp['R12 铜波动'] = rvol(yahoo('HGF'))
comp['R13 新兴市场股票波动'] = rvol(yahoo('EEM', 'adj'))
baa, aaa = fred('BAA10Y'), fred('AAA10Y')
comp['C1 Baa-国债'] = baa
comp['C2 Baa-Aaa'] = (baa - aaa).dropna()
hy = (yahoo('VWEHX', 'adj') / yahoo('VFITX', 'adj')).dropna()
comp['C3 高收益债相对回撤'] = -(hy / hy.rolling(252, min_periods=252).max() - 1) * 100
ted = fred('TEDRATE')
comp['F1 TED利差'] = ted[ted.index <= '2022-01-21']
tb3 = fred('DTB3')
comp['F2 商业票据-国债'] = (fred('DCPF3M') - tb3).dropna()
comp['F3 联邦基金-国债'] = (fred('DFF') - tb3).dropna()
comp['S1 SKEW'] = cboe('skew', 'SKEW')
v, v3 = yahoo('VIX'), yahoo('VIX3M')
comp['S2 VIX/VIX3M'] = (v / v3).dropna()
audjpy = (fred('DEXUSAL') * fred('DEXJPUS')).dropna()
comp['S3 澳元日元下跌'] = -np.log(audjpy / audjpy.shift(21)) * 100
mmf = fred('WRMFNS')
w1 = (mmf / mmf.shift(4) - 1) * 100
w1.index = w1.index + pd.Timedelta(days=7)  # 晚 7 天才算已知
comp['W1 货币基金流入'] = w1


def align(s):
    """对齐到 ACWI 交易日：沿用最近读数最多 5 个交易日"""
    s = s.dropna()
    s = s[~s.index.duplicated(keep='last')]
    u = s.reindex(s.index.union(AX)).sort_index()
    src = pd.Series(np.where(u.notna(), np.arange(len(u)), np.nan), index=u.index).ffill()
    u = u.ffill()
    # 用 ACWI 交易日计算陈旧天数
    a = u.reindex(AX)
    srcdate = pd.Series(u.index[src.reindex(AX).fillna(0).astype(int)], index=AX)
    srcdate[src.reindex(AX).isna()] = pd.NaT
    pos_ax = pd.Series(np.arange(len(AX)), index=AX)
    pos_src = np.searchsorted(AX.values, srcdate.values.astype('datetime64[ns]'), side='left')
    age = pos_ax.values - pos_src
    a[(age > 5) | srcdate.isna().values] = np.nan
    return a


X = pd.DataFrame({k: align(s) for k, s in comp.items()})


def zscores(df, mode):
    if mode == 'expanding':
        m = df.expanding(min_periods=504).mean()
        sd = df.expanding(min_periods=504).std()
        return (df - m) / sd
    base = df[df.index >= '2000-01-01']
    return (df - base.mean()) / base.std()


def share_series(z):
    d10 = z - z.shift(10)
    avail = d10.notna()
    hit = (d10 > 0.5) & avail
    n = avail.sum(axis=1)
    sh = hit.sum(axis=1) / n.replace(0, np.nan)
    sh[n < 8] = np.nan
    return sh, hit, n, d10


def episodes(trig):
    trig = trig.fillna(False).astype(bool)
    on = trig.rolling(10, min_periods=1).max().astype(bool)
    start = on & ~on.shift(1, fill_value=False)
    eps = []
    cur = None
    for d, o in on.items():
        if o and cur is None:
            cur = d
        if not o and cur is not None:
            eps.append((cur, prev))
            cur = None
        prev = d
    if cur is not None:
        eps.append((cur, None))  # 截至数据末仍开启
    return on, start, eps


bofa = list(csv.DictReader((HERE / 'bofa_table.csv').open()))
for b in bofa:
    for k in ('ret', 'maxdd', 'maxdu'):
        b[k] = float(b[k])
pos = pd.Series(np.arange(len(AX)), index=AX)


def axpos(d):
    return int(np.searchsorted(AX.values, np.datetime64(pd.Timestamp(d)), side='left'))


BOFA_START = [axpos(b['start']) for b in bofa]


def f1_match(eps, lo='2000-01-03', hi='2025-12-31'):
    starts = [axpos(s) for s, _ in eps if pd.Timestamp(lo) <= s <= pd.Timestamp(hi)]
    used = set()
    hits = []
    for bi, bp in enumerate(BOFA_START):
        best = None
        for j, sp in enumerate(starts):
            if j in used or abs(sp - bp) > 10:
                continue
            if best is None or abs(sp - bp) < abs(starts[best] - bp):
                best = j
        if best is not None:
            used.add(best)
            hits.append((bi + 1, starts[best] - bp))
    f1 = 2 * len(hits) / (len(starts) + len(BOFA_START))
    return {'n_replica': len(starts), 'hits': len(hits), 'f1': round(f1, 4),
            'matched': [{'bofa': n, 'lag_days': l} for n, l in hits]}


res = {'spec': 'SPEC.md', 'axis': [str(AX[0].date()), str(AX[-1].date())],
       'components': {k: {'first': str(comp[k].dropna().index[0].date()),
                          'last': str(comp[k].dropna().index[-1].date())} for k in comp}}

# ---------- 2. 校准 θ（只看日期） ----------
cal = {}
variants = {}
for mode in ('expanding', 'full'):
    z = zscores(X, mode)
    sh, hit, n, d10 = share_series(z)
    variants[mode] = (sh, hit, n, d10)
    cal[mode] = {}
    for th in (0.15, 0.20, 0.25, 0.30, 0.35, 0.40):
        _, _, eps = episodes(sh >= th)
        cal[mode][f'{th:.2f}'] = f1_match(eps)
res['calibration'] = cal


def pick(c):
    return max(c, key=lambda k: (c[k]['f1'], -abs(float(k) - 0.25)))


TH = float(pick(cal['expanding']))
TH_FULL = float(pick(cal['full']))
res['theta'] = {'expanding': TH, 'full': TH_FULL}

# A2 OFR
ofr = pd.read_csv(RAW / 'ofr_fsi.csv')
ofr.index = pd.to_datetime(ofr['Date'])
ofr = align(ofr['OFR FSI'].astype(float))
od10 = ofr - ofr.shift(10)
osd = od10.expanding(min_periods=504).std()
cal_ofr = {}
for k in (1.0, 1.5, 2.0, 2.5):
    _, _, eps = episodes(od10 > k * osd)
    cal_ofr[f'{k:.1f}'] = f1_match(eps)
res['calibration_ofr'] = cal_ofr
K_OFR = float(max(cal_ofr, key=lambda k: (cal_ofr[k]['f1'], -abs(float(k) - 1.5))))
res['k_ofr'] = K_OFR

sh, hit, n, d10 = variants['expanding']
on_rep, start_rep, eps_rep = episodes(sh >= TH)
on_full, _, eps_full = episodes(variants['full'][0] >= TH_FULL)
on_ofr, _, eps_ofr = episodes(od10 > K_OFR * osd)
res['episodes'] = {
    'replica': [[str(s.date()), str(e.date()) if e is not None else None] for s, e in eps_rep],
    'replica_full': [[str(s.date()), str(e.date()) if e is not None else None] for s, e in eps_full],
    'ofr': [[str(s.date()), str(e.date()) if e is not None else None] for s, e in eps_ofr],
}

# ---------- 3.1 核对美银表格 ----------
P = acwi.values


def window_stats(i0, i1):
    seg = P[i0:i1 + 1] / P[i0] - 1
    return seg[-1], min(seg.min(), 0), max(seg.max(), 0)


audit = []
for b in bofa:
    i0, i1 = axpos(b['start']), axpos(b['end'])
    r, dd, du = window_stats(i0, i1)
    audit.append({'n': int(b['n']), 'ret': round(r * 100, 1), 'bofa_ret': b['ret'], 'maxdd': round(dd * 100, 1),
                  'bofa_maxdd': b['maxdd'], 'maxdu': round(du * 100, 1), 'bofa_maxdu': b['maxdu'],
                  'len': i1 - i0})
res['audit'] = {'rows': audit,
                'max_abs_diff_ret': max(abs(a['ret'] - a['bofa_ret']) for a in audit),
                'max_abs_diff_dd': max(abs(a['maxdd'] - a['bofa_maxdd']) for a in audit),
                'n_within_1pp': sum(abs(a['ret'] - a['bofa_ret']) <= 1 and abs(a['maxdd'] - a['bofa_maxdd']) <= 1
                                    for a in audit)}

# ---------- 3.2 基准率 ----------


def base_rate(rows, lo, hi, cond):
    lo_i, hi_i = axpos(lo), axpos(hi)
    probs = []
    sims = np.zeros(NPERM)
    for a in rows:
        L = a['len']
        cand = np.arange(lo_i, min(hi_i, len(P) - 1 - L) + 1)
        mins = np.array([P[i:i + L + 1].min() / P[i] - 1 for i in cand])
        ok = cond(mins)
        probs.append(float(ok.mean()))
        sims += ok[RNG.integers(0, len(cand), NPERM)]
    return probs, sims


early = [a for a in audit if a['n'] <= 15]
late = [a for a in audit if a['n'] >= 16]
p_e, s_e = base_rate(early, '2000-01-03', '2012-12-31', lambda m: m <= -0.05)
p_l, s_l = base_rate(late, '2013-01-02', '2025-12-31', lambda m: m > -0.05)
obs_e = sum(1 for a in early if a['bofa_maxdd'] <= -5)
obs_l = sum(1 for a in late if a['bofa_maxdd'] > -5)
res['base_rate'] = {
    '2000_2012_drawdown_ge5': {'observed': obs_e, 'of': len(early), 'random_expected': round(sum(p_e), 2),
                               'p_value': float((s_e >= obs_e).mean())},
    '2013_2025_within5_of_low': {'observed': obs_l, 'of': len(late), 'random_expected': round(sum(p_l), 2),
                                 'p_value': float((s_l >= obs_l).mean())},
}

# ---------- 3.3 事件窗口 ----------
HS = (21, 63, 126, 252)
SEGS = {'1990-1999': ('1990-01-01', '1999-12-31'), '2000-2012': ('2000-01-01', '2012-12-31'),
        '2013-2026': ('2013-01-01', '2026-12-31')}


def fwd(i, h):
    e = i + 1
    return P[e + h] / P[e] - 1 if e + h < len(P) else np.nan


def event_table(starts_pos):
    out = {}
    for seg, (lo, hi) in SEGS.items():
        lo_i, hi_i = axpos(lo), min(axpos(hi), len(P) - 1)
        if hi_i >= len(AX) or AX[min(hi_i, len(AX) - 1)] > pd.Timestamp(hi):
            hi_i -= 1
        ev = [i for i in starts_pos if lo_i <= i <= hi_i]
        o = {'n_signals': len(ev)}
        for h in HS:
            r = np.array([fwd(i, h) for i in ev])
            r = r[~np.isnan(r)]
            allr = np.array([fwd(i, h) for i in range(lo_i, hi_i + 1)])
            allr = allr[~np.isnan(allr)]
            if len(r) == 0:
                o[h] = {'n': 0}
                continue
            perm = np.array([allr[RNG.integers(0, len(allr), len(r))].mean() for _ in range(NPERM)])
            o[h] = {'n': int(len(r)), 'mean': round(r.mean() * 100, 2), 'median': round(float(np.median(r)) * 100, 2),
                    'win': round(float((r > 0).mean()), 3), 'uncond_mean': round(allr.mean() * 100, 2),
                    'uncond_median': round(float(np.median(allr)) * 100, 2),
                    'uncond_win': round(float((allr > 0).mean()), 3),
                    'perm_p': round(float((perm >= r.mean()).mean()), 4)}
        out[seg] = o
    return out


bofa_starts = BOFA_START + [axpos('2026-11-25')]
rep_starts = [axpos(s) for s, _ in eps_rep]
full_starts = [axpos(s) for s, _ in eps_full]
ofr_starts = [axpos(s) for s, _ in eps_ofr]
res['events'] = {'bofa': event_table(bofa_starts), 'replica': event_table(rep_starts),
                 'replica_full': event_table(full_starts), 'ofr': event_table(ofr_starts)}

# ---------- 3.4 策略 ----------
cash = fred('DTB3').reindex(AX).ffill().shift(1).fillna(0) / 100 / 252
ra = acwi.pct_change().fillna(0)


def run_weights(w):
    """w_t = t 日收盘后持有的股票仓位（已含 t+1 成交的滞后）；收益 t→t+1 用 w_t"""
    wl = w.shift(1).fillna(w.iloc[0])
    gross = wl * ra + (1 - wl) * cash
    cost = w.diff().abs().fillna(0) * COST
    return gross - cost


def contrarian_w(starts_pos):
    w = np.full(len(AX), 0.8)
    for i in starts_pos:
        w[i + 1:min(i + 1 + 63, len(AX))] = 1.0  # t+1 收盘成交
    return pd.Series(w, index=AX)


def riskoff_w(on):
    o = on.reindex(AX).fillna(False).astype(bool).values
    w = np.ones(len(AX))
    w[1:][o[:-1]] = 0.5  # t 日收盘才知道开启，t+1 收盘降仓
    return pd.Series(w, index=AX)


def bofa_on():
    on = pd.Series(False, index=AX)
    for b in bofa:
        on.iloc[axpos(b['start']):axpos(b['end']) + 1] = True
    on.iloc[axpos('2026-11-25'):] = True
    return on


def metrics(r):
    if len(r) < 20:
        return None
    eq = (1 + r).cumprod()
    yrs = len(r) / 252
    ex = r - cash.reindex(r.index)
    return {'cagr': round((eq.iloc[-1] ** (1 / yrs) - 1) * 100, 2),
            'mdd': round(float((eq / eq.cummax() - 1).min()) * 100, 2),
            'sharpe': round(float(ex.mean() / r.std() * np.sqrt(252)), 3)}


STRAT_SEGS = dict(SEGS, **{'全期': ('1990-01-01', '2026-12-31')})


def strat_report(w):
    r = run_weights(w)
    out = {}
    for seg, (lo, hi) in STRAT_SEGS.items():
        m = (AX >= lo) & (AX <= hi)
        avg = float(w[m].mean())
        const = run_weights(pd.Series(avg, index=AX))
        out[seg] = {'strategy': metrics(r[m]), 'hold100': metrics(run_weights(pd.Series(1.0, index=AX))[m]),
                    'same_avg_const': metrics(const[m]), 'avg_weight': round(avg, 3)}
    return out


res['strategies'] = {
    'contrarian_bofa': strat_report(contrarian_w(bofa_starts)),
    'contrarian_replica': strat_report(contrarian_w(rep_starts)),
    'riskoff_bofa': strat_report(riskoff_w(bofa_on())),
    'riskoff_replica': strat_report(riskoff_w(on_rep)),
}

# ---------- 3.5 当下 ----------
recent = []
for d in AX[-15:]:
    hits = [k for k in X.columns if bool(hit.loc[d, k])]
    recent.append({'date': str(d.date()), 'share': None if pd.isna(sh.loc[d]) else round(float(sh.loc[d]), 3),
                   'n': int(n.loc[d]), 'on': bool(on_rep.loc[d]), 'hits': hits,
                   'ofr_d10_over_sd': None if pd.isna(osd.loc[d]) else round(float(od10.loc[d] / osd.loc[d]), 2)})
res['recent'] = recent

# 复刻命中的分项计数（美银各次开始日附近）
res['bofa_start_shares'] = [{'n': int(b['n']), 'start': b['start'],
                             'max_share_pm10': round(float(sh.iloc[max(0, p - 10):p + 11].max()), 3)
                             if sh.iloc[max(0, p - 10):p + 11].notna().any() else None,
                             'n_components': int(n.iloc[p])} for b, p in zip(bofa, BOFA_START)]

(HERE / 'results.json').write_text(json.dumps(res, ensure_ascii=False, indent=1, default=str) + '\n')
out = pd.DataFrame({'share': sh.round(4), 'n': n, 'on': on_rep.astype(int), 'acwi': acwi.round(2)})
out[out.index >= '1990-01-01'].to_csv(HERE / 'signals.csv', index_label='date')

src = {p.name: hashlib.sha256(p.read_bytes()).hexdigest() for p in sorted(RAW.iterdir()) if p.is_file()}
(ROOT / 'data-raw/bofa-css/SOURCES.md').write_text(
    '# L-119 原始下载（只留本机，raw/ 已在 .gitignore）\n\n'
    '2026-12-01 取数。Yahoo Finance chart v8（日线；MSCI ACWI 为 ^892400-USD-STRD 价格指数）、FRED fredgraph.csv、'
    'CBOE 指数历史 CSV、OFR 金融压力指数 fsi.csv。请求不带个人信息。\n\n| 文件 | sha256 |\n|---|---|\n'
    + ''.join(f'| {k} | `{v}` |\n' for k, v in src.items()))
print(json.dumps({k: res[k] for k in ('theta', 'k_ofr')}, ensure_ascii=False))
print('calib expanding', {k: (v['n_replica'], v['hits'], v['f1']) for k, v in cal['expanding'].items()})
print('calib full', {k: (v['n_replica'], v['hits'], v['f1']) for k, v in cal['full'].items()})
print('calib ofr', {k: (v['n_replica'], v['hits'], v['f1']) for k, v in cal_ofr.items()})
