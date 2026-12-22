"""L-004 四只宽基择时、L-152 与红利低波各半、L-149 红利低波单独持有、对照；以及换标的检查。"""
import sys, os, itertools
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from lib import *
CAL = idx('H00300').index; CAL = CAL[CAL <= pd.Timestamp('2026-11-27')]
BULL, RATIO, MA = bull()
FOUR = ['510300', '510500', '512100', '159915']
_e = {}
def E(c):
    if c not in _e: _e[c] = etf(c)
    return _e[c]

def legs(code, dates):
    d = E(code).reindex(dates); return d.on.fillna(1.0).values, d.id.fillna(1.0).values
def pos_etf(code, dates, **k): return hold_state(E(code).P, BULL, **k).reindex(dates).ffill().fillna(0)

def h300(dates, prev, c=C_ETF):
    s = idx('H00300'); f = (s / s.shift(1)).reindex(dates).values.copy(); f[0] *= 1 - c; return f

def subs(codes, dates, prev, rate=CASH, c=C_ETF, delay=0, mode='next', shift=None):
    cs = cash_leg(dates, prev, rate); out = []; ps = []
    for x in codes:
        on, id_ = legs(x, dates)
        if mode == 'old':
            q = pos_etf_old(x, dates); f = sub_open_sellclose(q.pos.values.astype(float), q.sc.values.astype(bool), on, id_, cs, c); p = q.pos.values
        elif mode == 'hold': p = np.ones(len(dates)); f = sub_open(p, on, id_, cs, c)
        else:
            p = pos_etf(x, dates, delay=delay).values.astype(float)
            if shift is not None: p = np.stack([np.roll(p, s) for s in shift])
            f = sub_open(p, on, id_, cs, c)
        out.append(f); ps.append(p)
    return out, ps
def pos_etf_old(code, dates):
    q = hold_state(E(code).P, BULL, mode='old').reindex(dates); q['pos'] = q.pos.ffill().fillna(0); q['sc'] = q.sc.fillna(False); return q

def blend(fs, w=None):
    """各子账户起点等分（或按 w），之后漂移。返回组合逐日因子与每日各子账户占比。"""
    n = [np.cumprod(f, -1) for f in fs]; w = np.ones(len(fs)) / len(fs) if w is None else np.asarray(w)
    V = sum(a * b for a, b in zip(w, n)); f = V / np.concatenate([np.ones(V.shape[:-1] + (1,)), V[..., :-1]], -1)
    return f, [a * b / V for a, b in zip(w, n)]

def exposures(shares, ps): return np.stack([s * p for s, p in zip(shares, ps)], 1)
def lag1(W): return np.vstack([W[:1] * 0, W[:-1]])     # 当日承担隔夜收益的权重（同仓位对照取均值用收盘权重）
def tr(code, dates):
    P = E(code).P.reindex(dates.union(E(code).P.index)).ffill(); return (P / P.shift(1)).reindex(dates).fillna(1).values - 1
def turnover(shares, ps, yrs): return float(sum((np.abs(np.diff(np.r_[0, p])) * s).sum() for s, p in zip(shares, ps)) / yrs)

def L004(id_, name, codes, start, full=True, save=True):
    dates, prev = window(CAL, start, '2026-11-27'); fb = h300(dates, prev); yrs = (dates[-1] - prev).days / 365.25
    fs, ps = subs(codes, dates, prev); f, sh = blend(fs); W = exposures(sh, ps)
    if not full: return f, fb, dates, prev, W
    R = np.stack([tr(x, dates) for x in codes], 1); cs = cash_leg(dates, prev, CASH)
    hold, _ = blend(subs(codes, dates, prev, mode='hold')[0]); same, k = same_exposure(W, R, cs, dates, prev)
    sft = shifts(len(dates)); FK, _ = blend(subs(codes, dates, prev, shift=sft)[0])
    v = {'cash0': blend(subs(codes, dates, prev, rate=0)[0])[0], 'old_sell_same_close': blend(subs(codes, dates, prev, mode='old')[0])[0],
         'old_sell_same_close_cash0': blend(subs(codes, dates, prev, mode='old', rate=0)[0])[0]}
    ex = {'variants': {a: cmp2(b, fb, dates, prev) for a, b in v.items()}, 'per_asset': {}, 'same_exposure_weights': dict(zip(codes, k.round(4).tolist())),
          'state_at_start': {x: int(p[0]) for x, p in zip(codes, ps)}, 'state_at_end': {x: int(p[-1]) for x, p in zip(codes, ps)}}
    for x, a, p in zip(codes, fs, ps):
        h = subs([x], dates, prev, mode='hold')[0][0]
        ex['per_asset'][x] = {**cmp2(a, h, dates, prev), 'vs_h300': {q: z for q, z in cmp2(a, fb, dates, prev).items() if q in ('d_cagr', 'd_mdd', 'pass')}, 'exposure': float(p.mean()), 'trades': int(np.abs(np.diff(np.r_[0, p])).sum())}
    if len(codes) > 1:
        ex['leave_one_out'] = {x: cmp2(blend([a for y, a in zip(codes, fs) if y != x])[0], fb, dates, prev) for x in codes}
        ex['leave_one_out_vs_own_hold'] = {x: cmp2(blend([a for y, a in zip(codes, fs) if y != x])[0], blend([a for y, a in zip(codes, subs(codes, dates, prev, mode='hold')[0]) if y != x])[0], dates, prev) for x in codes}
    return entry(id_, name, dates, prev, f, fb, '沪深300全收益', {'四只等分一直持有': hold}, same, W.sum(1), turnover(sh, ps, yrs),
                 blend(subs(codes, dates, prev, c=2 * C_ETF)[0])[0], blend(subs(codes, dates, prev, delay=1)[0])[0], placebo(f, FK, fb, dates, prev), extra=ex, save=save)

# ---------- L-152 ----------
def combo(fl, fb_, held, dates, w, yearly, c):
    """红利低波一侧 fl、择时整块 fb_（可带 K 维）；yearly：每年首个交易日收盘恢复 w。择时一侧按当时持仓比例收费。"""
    fb_ = np.atleast_2d(fb_); held = np.atleast_2d(held); K, T = fb_.shape
    a, b = np.full(K, w), np.full(K, 1 - w); F = np.zeros((K, T)); S = np.zeros((K, T)); TO = np.zeros((K, T))
    first = np.r_[False, dates.year[1:] != dates.year[:-1]]
    for t in range(T):
        v0 = a + b; a = a * fl[t]; b = b * fb_[:, t]; V = a + b
        if yearly and first[t]:
            to = np.abs(w * V - a) + np.abs((1 - w) * V - b) * held[:, t]; TO[:, t] = to / V; V = V - c * to; a, b = w * V, (1 - w) * V
        F[:, t] = V / v0; S[:, t] = a / V
    return F, S, TO

def L152(id_, name, start, yearly, rate, lv='512890', codes=FOUR, end='2026-11-27', save=True, w=.5):
    dates, prev = window(CAL, start, end); fb = h300(dates, prev); yrs = (dates[-1] - prev).days / 365.25
    def run(rate=rate, c=C_ETF, delay=0, shift=None, mode='next', w=w, codes=codes, yearly=yearly):
        fs, ps = subs(codes, dates, prev, rate=rate, c=c, delay=delay, shift=shift, mode=mode); f, sh = blend(fs)
        held = sum(s * p for s, p in zip(sh, ps)); fl = sub_open(np.ones(len(dates)), *legs(lv, dates), np.zeros(len(dates)), c)
        F, S, TO = combo(fl, f, held, dates, w, yearly, c); return F, S, TO, fs, ps, f, sh, held, fl
    F, S, TO, fs, ps, fT, sh, held, fl = run(); f = F[0]; S = S[0]
    W = np.column_stack([S] + [(1 - S) * s * p for s, p in zip(sh, ps)]); R = np.stack([tr(x, dates) for x in [lv] + codes], 1)
    same, k = same_exposure(W, R, cash_leg(dates, prev, rate), dates, prev)
    hb = blend(subs(codes, dates, prev, mode='hold')[0])[0]; sft = shifts(len(dates)); FK = run(shift=sft)[0]
    hh = blend([fl, hb])[0]
    ex = {'variants': {'cash0': cmp2(run(rate=0)[0][0], fb, dates, prev), 'cash1.5%': cmp2(run(rate=CASH)[0][0], fb, dates, prev),
                       'old_sell_same_close': cmp2(run(mode='old')[0][0], fb, dates, prev), 'w33': cmp2(run(w=1/3)[0][0], fb, dates, prev), 'w67': cmp2(run(w=2/3)[0][0], fb, dates, prev),
                       **{f'drop_{x}': cmp2(run(codes=[y for y in codes if y != x])[0][0], fb, dates, prev) for x in codes}},
          'same_exposure_weights': dict(zip([lv] + codes, k.round(4).tolist()))}
    # 剔除红利强势期 2021-02 ~ 2024-02
    m = ~((dates >= '2021-02-01') & (dates <= '2024-02-29')); y = m.sum() / len(m) * yrs
    def cut(z): v = nav_of(z[m]); return float(v[-1] ** (1 / y) - 1), mdd(v)
    ex['ex_dividend_boom_2021_02_2024_02'] = {n: dict(zip(('cagr', 'mdd'), cut(z))) for n, z in {'strategy': f, '沪深300全收益': fb, '规则④': fT, '四宽基持有': hb, lv: fl}.items()}
    g = ex['ex_dividend_boom_2021_02_2024_02']; dc = g['strategy']['cagr'] - g['沪深300全收益']['cagr']; dm = abs(g['strategy']['mdd']) - abs(g['沪深300全收益']['mdd']); g['d_cagr'], g['d_mdd'], g['pass'] = dc, dm, bool(dc > dm and dc >= -.01)
    pl = placebo(f, FK, fb, dates, prev)
    trn = float(np.sum([(np.abs(np.diff(np.r_[0, p])) * s * (1 - S)).sum() for s, p in zip(sh, ps)]) + TO.sum()) / yrs
    return entry(id_, name, dates, prev, f, fb, '沪深300全收益', {'规则④（四只）': fT, '四宽基持有': hb, f'单持{lv}': fl, '红利低波与四宽基持有各半': hh}, same, W.sum(1), trn,
                 run(c=2 * C_ETF)[0][0], run(delay=1)[0][0], pl, extra=ex, save=save)

# ---------- 指数代理（收盘成交）----------
def idx_pos(P, shift=None, **k): return hold_state(P, BULL, **k)
def Lidx(id_, name, codes, start, end, lv=None, yearly=False, save=True, own=True):
    dates, prev = window(CAL, start, end); fb = h300(dates, prev); yrs = (dates[-1] - prev).days / 365.25; T = len(dates)
    P = {x: idx(x) for x in codes}; R = {x: (P[x] / P[x].shift(1)).reindex(dates).fillna(1).values - 1 for x in codes}
    def run(rate=CASH, c=C_ETF, delay=0, mode='next', shift=None, codes=codes):
        fs, ps = [], []; cs = cash_leg(dates, prev, rate)
        for x in codes:
            q = hold_state(P[x], BULL, mode=mode, delay=delay); q = q.pos if mode == 'old' else q
            p0 = float(q.reindex([prev]).fillna(0).iloc[0]); p = q.reindex(dates).ffill().fillna(0).values.astype(float)
            if shift is not None: p = np.stack([np.roll(p, s) for s in shift]); p0 = 0.0
            fs.append(sub_close(p, R[x], cs, c, p0)); ps.append(p)
        f, sh = blend(fs)
        if lv:
            L = idx(lv); fl = (L / L.shift(1)).reindex(dates).fillna(1).values.copy(); fl[0] *= 1 - c
            F, S, _ = combo(fl, f, sum(a * b for a, b in zip(sh, ps)), dates, .5, yearly, c); return (F if shift is not None else F[0]), fs, ps, sh, S[0]
        return f, fs, ps, sh, None
    f, fs, ps, sh, S = run(); W = exposures(sh, ps); RR = np.stack([R[x] for x in codes], 1)
    if lv: W = np.column_stack([S, W * (1 - S)[:, None]]); L = idx(lv); RR = np.column_stack([(L / L.shift(1)).reindex(dates).fillna(1).values - 1, RR])
    WL = lag1(W); same, k = same_exposure(WL, RR, cash_leg(dates, prev, CASH), dates, prev)
    holds = []
    for x in codes: z = 1 + R[x]; z = z.copy(); z[0] *= 1 - C_ETF; holds.append(z)
    hold = blend(holds)[0]; FK = run(shift=shifts(T))[0]
    ex = {'variants': {'cash0': cmp2(run(rate=0)[0], fb, dates, prev), 'old_sell_same_close': cmp2(run(mode='old')[0], fb, dates, prev), 'old_sell_same_close_cash0': cmp2(run(mode='old', rate=0)[0], fb, dates, prev)}, 'per_index': {}}
    olds = run(mode='old', rate=0)[1]
    for x, a, o, h, p in zip(codes, fs, olds, holds, ps):
        ex['per_index'][x] = {**cmp2(a, h, dates, prev), 'exposure': float(p.mean()), 'old_rule_cash0': cmp2(o, h / np.r_[1 - C_ETF, np.ones(T - 1)], dates, prev)}
    pi = ex['per_index'].values(); ex['count_pass_vs_own_hold'] = [sum(v['pass'] for v in pi), len(codes)]; ex['count_pass_old_rule'] = [sum(v['old_rule_cash0']['pass'] for v in pi), len(codes)]
    ex['count_shallower_mdd'] = sum(v['d_mdd'] < 0 for v in pi); ex['count_higher_cagr'] = sum(v['d_cagr'] > 0 for v in pi)
    ex['median_d_cagr'] = float(np.median([v['d_cagr'] for v in pi])); ex['median_d_mdd'] = float(np.median([v['d_mdd'] for v in pi]))
    ex['median_d_cagr_old_rule'] = float(np.median([v['old_rule_cash0']['d_cagr'] for v in pi])); ex['median_d_mdd_old_rule'] = float(np.median([v['old_rule_cash0']['d_mdd'] for v in pi]))
    return entry(id_, name, dates, prev, f, fb, '沪深300全收益', {'同一批指数等分一直持有': hold}, same, W.sum(1), None if lv else turnover(sh, ps, yrs), run(c=2 * C_ETF)[0], run(delay=1)[0], placebo(f, FK, fb, dates, prev), extra=ex, save=save)

# ---------- L-149 ----------
def L149(id_, name, lvs, start, end, bm='H00300', notes='', fee=0.0):
    ix = lvs.index; dates, prev = window(ix[ix <= pd.Timestamp(end)], start, end)
    f = (lvs / lvs.shift(1)).reindex(dates).values.copy(); f[0] *= 1 - C_ETF
    b = idx('H00300').reindex(ix).ffill(); fb = (b / b.shift(1)).reindex(dates).values.copy(); fb[0] *= 1 - C_ETF
    d = idx('H00922').reindex(ix).ffill(); fd = (d / d.shift(1)).reindex(dates).values.copy(); fd[0] *= 1 - C_ETF
    yrs = (dates[-1] - prev).days / 365.25; ex = {}
    m = ~((dates >= '2021-02-18') & (dates <= '2024-02-05'))
    if (~m).sum() > 10:
        r = f.copy(); r[~m] = fb[~m]; ex['boom_replaced_by_h300'] = cmp2(r, fb, dates, prev)
        y = m.sum() / len(m) * yrs; vs, vb = nav_of(f[m]), nav_of(fb[m]); a, b_ = vs[-1] ** (1 / y) - 1, vb[-1] ** (1 / y) - 1; dc, dm = float(a - b_), abs(mdd(vs)) - abs(mdd(vb))
        ex['boom_removed'] = {'cagr': float(a), 'mdd': mdd(vs), 'b_cagr': float(b_), 'b_mdd': mdd(vb), 'd_cagr': dc, 'd_mdd': dm, 'pass': bool(dc > dm and dc >= -.01)}
        s = cmp2(f[~m], fb[~m], dates[~m], dates[np.argmax(~m) - 1]); ex['boom_only'] = s
    n = pd.Series(nav_of(f)[1:], dates); nb = pd.Series(nav_of(fb)[1:], dates); w3 = 3 * ANN
    if len(dates) > w3 + 50:
        a = (n / n.shift(w3)).dropna(); b3 = (nb / nb.shift(w3)).dropna(); ex['roll3y'] = {'share_beats': float((a > b3).mean()), 'worst_3y_total': float(a.min() - 1)}
    c2 = f.copy(); c2[0] *= (1 - 2 * C_ETF) / (1 - C_ETF)
    return entry(id_, name, dates, prev, f, fb, '沪深300全收益', {'中证红利全收益': fd}, None, np.ones(len(dates)), 1 / yrs, c2, None, None, notes, ex)

if __name__ == '__main__':
    stage = sys.argv[1]; out = []
    if stage == 'etf':
        out.append(L004('L-004/etf4', '规则④ 四只宽基 ETF（次日开盘成交，空仓 1.5%）', FOUR, '2018-01-02'))
        out.append(L004('L-004/etf4-2020', '规则④ 同上，2020 年起步', FOUR, '2020-01-02'))
        for c, s in [('510300', '2013-01-04'), ('510500', '2014-01-02'), ('159915', '2013-01-04'), ('512100', '2018-01-02')]:
            out.append(L004(f'L-004/{c}', f'规则④ 单只 {c}', [c], s))
        d, p = window(CAL, '2018-01-02', '2026-11-27'); fb = h300(d, p); fs = subs(FOUR, d, p, mode='hold')[0]; h, sh = blend(fs)
        out.append(entry('CTRL/ew4', '对照：四只宽基等分一直持有', d, p, h, fb, '沪深300全收益', None, None, np.ones(len(d)), 0.0))
        ix = idx('H00300').index; d, p = window(ix, '2005-01-04'); fb = h300(d, p)
        out.append(entry('CTRL/h300', '对照：一直持有沪深300全收益', d, p, fb, fb, '沪深300全收益', None, None, np.ones(len(d)), 0.0))
    if stage == 'swap':
        pool = ['510050', '510180', '159901', '159902', '510300', '510500', '512100', '159915', '159949', '159919', '510330', '159922', '512500']
        res = {}
        for st in ('2018-01-02', '2020-01-02'):
            d, p = window(CAL, st, '2026-11-27'); fb = h300(d, p); nm = pool[:9]
            T = {x: subs([x], d, p)[0][0] for x in pool}; H = {x: subs([x], d, p, mode='hold')[0][0] for x in pool}
            one = {x: {'vs_own_hold': cmp2(T[x], H[x], d, p), 'vs_h300': {k: v for k, v in cmp2(T[x], fb, d, p).items() if k in ('d_cagr', 'd_mdd', 'pass')}} for x in pool}
            combos = []
            for c in itertools.combinations(nm, 4):
                f = blend([T[x] for x in c])[0]; g = blend([H[x] for x in c])[0]; a, b = cmp2(f, fb, d, p), cmp2(f, g, d, p)
                combos.append((c, a['cagr'], a['mdd'], a['d_cagr'], a['d_mdd'], a['pass'], b['d_cagr'], b['d_mdd'], b['pass']))
            i0 = [set(x[0]) for x in combos].index(set(FOUR)); arr = np.array([x[1:] for x in combos], float)
            same = {'+'.join(c): cmp2(blend([T[x] for x in c])[0], fb, d, p) for c in [('159919', '159922', '512100', '159915'), ('510330', '512500', '512100', '159949'), ('510050', '510500', '512100', '159915'), ('510300', '159901', '510500', '159902')]}
            q = lambda j: {str(z): float(np.quantile(arr[:, j], z)) for z in (0, .1, .25, .5, .75, .9, 1)}
            res[st] = {'pool_of_9': nm, 'n_combos': len(combos), 'pass_share_vs_h300': float(arr[:, 4].mean()), 'pass_share_vs_own_hold': float(arr[:, 7].mean()),
                       'cagr_q': q(0), 'mdd_q': q(1), 'd_cagr_vs_h300_q': q(2), 'd_mdd_vs_h300_q': q(3), 'd_cagr_vs_own_q': q(5), 'd_mdd_vs_own_q': q(6),
                       'chosen': {'cagr': arr[i0, 0], 'mdd': arr[i0, 1], 'cagr_rank_from_top': int((arr[:, 0] > arr[i0, 0]).sum() + 1), 'score_rank_from_top': int(((arr[:, 2] - arr[:, 3]) > (arr[i0, 2] - arr[i0, 3])).sum() + 1)}, 'single': one, 'named_swaps': same}
            print(st, {k: v for k, v in res[st].items() if k not in ('single',)}); print({x: (round(v['vs_own_hold']['cagr'], 4), round(v['vs_own_hold']['mdd'], 4), round(v['vs_own_hold']['d_cagr'], 4), v['vs_own_hold']['pass']) for x, v in one.items()})
        json.dump(res, open(f'{HERE}/swap-check.json', 'w'), ensure_ascii=False, indent=1, default=lambda o: o.item())
    if stage == 'l152':
        out.append(L152('L-152/base', '红利低波 512890 与规则④各半（原方案：不再平衡，空仓 0%）', '2020-01-02', False, 0.0))
        out.append(L152('L-152/yearly', '同上，每年恢复各半 + 空仓 1.5%', '2020-01-02', True, CASH))
        out.append(L152('L-152/base-2019', '原方案，512890 上市后最早起步', '2019-01-21', False, 0.0, save=False))
        out.append(L152('L-152/yearly-2019', '每年恢复 + 1.5%，最早起步', '2019-01-21', True, CASH, save=False))
        lv = idx('H20269'); e = E('512890').P
        out.append(L149('L-149/full', '红利低波指数单独持有（2014 年前是发布前回填）', lv, '2006-01-04', '2026-11-30', notes='2005-12-30 至 2013-12 为指数发布前回填，不能当成当时可以做到'))
        out.append(L149('L-149/backfill', '红利低波指数：仅回填段', lv, '2006-01-04', '2013-12-31', notes='整段为发布前回填'))
        out.append(L149('L-149/post2014', '红利低波指数：发布后', lv, '2014-01-02', '2026-11-30', notes='发布后，指数不扣费'))
        out.append(L149('L-149/L053', 'L-053 窗口 2014-01 至 2023-10', lv, '2014-01-02', '2023-10-31'))
        out.append(L149('L-149/etf512890', '512890 实盘（自己复权）', e, '2019-01-21', '2026-11-27', notes='2019–2021 年 ETF 比指数每年多 2.9 / 7.6 / 3.4 个百分点，主要是小规模基金的打新收益，不能外推'))
        i = lv.index.intersection(e.index); z = i[i >= '2019-01-18']; y = (z[-1] - z[0]).days / 365.25; ae, ai = (e[z[-1]] / e[z[0]]) ** (1 / y) - 1, (lv[z[-1]] / lv[z[0]]) ** (1 / y) - 1
        y3 = z[z >= '2021-12-31']; y2 = (y3[-1] - y3[0]).days / 365.25; print('跟踪差 全期 %.4f；2022 起 %.4f' % (ae - ai, (e[y3[-1]] / e[y3[0]]) ** (1 / y2) - (lv[y3[-1]] / lv[y3[0]]) ** (1 / y2)))
        out[-1]['tracking'] = {'etf_minus_index_full': float(ae - ai), 'etf_minus_index_2022on': float((e[y3[-1]] / e[y3[0]]) ** (1 / y2) - (lv[y3[-1]] / lv[y3[0]]) ** (1 / y2))}
    if stage == 'idx':
        P3 = ['H00300', 'H00905', 'H00852']
        out.append(Lidx('L-004/idx15-2005', '规则④ 15 个中证全收益指数，2005-07 至 2010（11/15 为回填）', IDX15, '2005-07-06', '2010-12-31'))
        out.append(Lidx('L-004/idx15-2011', '规则④ 15 个中证全收益指数，2011 年起', IDX15, '2011-01-04', '2026-11-27'))
        out.append(Lidx('L-004/proxy4-2011', '规则④ 四只宽基的指数代理，2011 年起', P3 + ['399606'], '2011-01-04', '2026-11-27'))
        out.append(Lidx('L-004/proxy3-2005', '规则④ 三只宽基指数代理（无创业板），含 2008', P3, '2005-07-06', '2026-11-27'))
        out.append(Lidx('L-152/proxy-base', '红利低波指数 + 三只宽基择时各半，不再平衡，含 2008（回填）', P3, '2006-01-04', '2026-11-27', lv='H20269'))
        out.append(Lidx('L-152/proxy-yearly', '同上，每年恢复各半', P3, '2006-01-04', '2026-11-27', lv='H20269', yearly=True))
    if out: json.dump(out, open(f'/private/tmp/bwrb/cn/part_{stage}.json', 'w'), ensure_ascii=False, default=lambda o: o.item())
