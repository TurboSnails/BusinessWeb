import sys; sys.path.insert(0, "/Users/hassan/WorkSpace/workspace/gupiaoWS/BusinessWeb/docs/research/full-rebacktest-2026-12-22/alt")
"""L-093 C1/C2 双低；L-137 X4（= L-139）BS 偏离 + 双低。主口径 = 当时可得资格（赎回公告日口径）。"""
from cb import *
from scipy.stats import norm, rankdata
D = CBData(); me = D.month_ends(); e0 = me[0] + 1; dates = D.dates[e0:]
idx = np.r_[0, D.idx[1:] / D.idx[:-1] - 1]; h3 = np.r_[0, D.h300[1:] / D.h300[:-1] - 1]
TERMS = {x['SECURITY_CODE']: x for x in json.load(open(RES + 'cn-select-frontier-2026-12-06/inputs-cb-terms.json'))['data']}


def parse_terms(c):
    x = TERMS.get(c)
    if not x or not x['VALUE_DATE']: return None
    rates = [float(a) for a in re.findall(r'(\d+(?:\.\d+)?)\s*[%％]', x['INTEREST_RATE_EXPLAIN'] or '')]
    if len(rates) < 3: return None
    t = re.sub(r'\s+', '', x['REDEEM_CLAUSE'] or ''); Y = len(rates); v = pd.Timestamp(x['VALUE_DATE'])
    mat = v + pd.DateOffset(years=Y)
    k = re.search(r'转股价格?的?(?:的)?(\d{3}(?:\.\d+)?)[%％]', t); K = float(k.group(1)) if k else 130.0
    head = re.split(r'有条件赎回|转股期', t)[0]   # 冻结后修正（COMPARE.md 修正 1）：只在到期条款里找，不碰强赎触发比例
    R = None
    for pat in (r'(?:面值|面值总额|票面金额|票面价值)的?(\d{3}(?:\.\d+)?)[%％]', r'(\d{3}(?:\.\d+)?)[%％]', r'(\d{3}(?:\.\d+)?)元'):
        m = re.search(pat, head)
        if m and 100 <= float(m.group(1)) <= 140: R = float(m.group(1)); break
    if R is None:   # 冻结后修正（COMPARE.md 修正 5）：「面值上浮 8%」= 108；「上浮 115%」已在上面按 115 读
        m = re.search(r'上浮至?(\d{1,2}(?:\.\d+)?)[%％]', head); R = 100 + float(m.group(1)) if m else None
    if R is None: R = 100 + rates[-1]
    elif re.search(r'不含最后一(?:期|年)', head): R += rates[-1]
    pay = [v + pd.DateOffset(years=i) for i in range(1, Y)]
    return dict(rates=rates, mat=mat, R=R, K=K, pay=pay)


T_ = {c: parse_terms(c) for c in D.codes}
LCV = np.log(D.cv)


def sigma(i):
    """120 个日变化里转股价未变（正股收盘*100/CV，相对变动 <= 0.1%）的日子，样本标准差*sqrt(252)；>=60 个才算。"""
    a = i - 120; cv = pd.DataFrame(D.cv[a:i + 1]).ffill().values if a >= 0 else None
    if a < 0: return np.full(len(D.codes), np.nan)
    K = pd.DataFrame(D.stk[a:i + 1] * 100 / D.cv[a:i + 1]).ffill().values
    with np.errstate(all='ignore'):
        ch = np.diff(np.log(D.cv[a:i + 1]), axis=0); same = np.abs(K[1:] / K[:-1] - 1) <= 0.001
        x = np.where(same & np.isfinite(ch), ch, np.nan); n = np.isfinite(x).sum(0)
        import warnings; warnings.simplefilter('ignore')
        return np.where(n >= 60, np.nanstd(x, axis=0, ddof=1) * math.sqrt(252), np.nan)


def bs_pool(i, el):
    """返回 {j: 偏离}"""
    sg = sigma(i); now = pd.Timestamp(D.dates[i]); r = D.shibor[i] / 100; y = r + .02; out = {}
    for j in np.flatnonzero(el & np.isfinite(sg)):
        t = T_[D.codes[j]]
        if t is None: continue
        tau = (t['mat'] - now).days / 365.25; cv = D.cv[i, j]
        if tau < .25 or cv >= t['K'] or not sg[j] > 0: continue
        V = sum(c * math.exp(-y * (d - now).days / 365.25) for c, d in zip(t['rates'], t['pay']) if d > now) + t['R'] * math.exp(-y * tau)
        s = sg[j] * math.sqrt(tau); d1 = (math.log(cv / t['R']) + (r + sg[j] ** 2 / 2) * tau) / s
        V += cv * norm.cdf(d1) - t['R'] * math.exp(-r * tau) * norm.cdf(d1 - s)
        out[int(j)] = D.raw[i, j] / V - 1
    return out


def mix_pick(i, el, n=20, pool=None):
    dv = bs_pool(i, el) if pool is None else pool; k = np.array(sorted(dv)); dl = np.round(D.raw[i, k] + D.prem[i, k], 6)
    sc = (rankdata([dv[int(j)] for j in k]) + rankdata(dl)) / 2
    return k[np.lexsort((np.array(D.codes)[k], sc))][:n]


def net(picks, kappa=.0015, ret=None):
    _, r, t, n = simulate(D, picks, kappa, ret); r = r.copy(); r[1] = (1 + r[0]) * (1 + r[1]) - 1   # 建仓成本并入首日
    return r[1:], t, n


def sched(rule, lag=0, el=D.elig_pit, same=False):
    P = []
    for q, i in enumerate(me):
        nm = rule[max(0, q - lag)]
        if lag and q: ok = el(i); nm = np.array([j for j in nm if ok[j]], int)
        P.append((i if same else i + 1, nm))
    return P


def ew(picks_pool, kappa=0.0015): return net(picks_pool, kappa)[0]


if __name__ == '__main__':
    import time; t0 = time.time()
    EL = {i: D.elig_pit(i) for i in me}; ELP = {i: D.elig_post(i) for i in me}
    pools = {i: bs_pool(i, EL[i]) for i in me}; print('bs', time.time() - t0)
    R = {'L-093/C1': [doublelow(D, i, EL[i]) for i in me], 'L-093/C2': [doublelow(D, i, EL[i], filt=True) for i in me],
         'L-137/X4': [mix_pick(i, EL[i], pool=pools[i]) for i in me]}
    RP = {'L-093/C1': [doublelow(D, i, ELP[i]) for i in me], 'L-093/C2': [doublelow(D, i, ELP[i], filt=True) for i in me],
          'L-137/X4': [mix_pick(i, ELP[i]) for i in me]}
    base = {}
    for i in me:
        cp = D.stockpx(i)
        base[i] = (np.flatnonzero(EL[i]), np.flatnonzero(EL[i] & (D.raw[i] >= 90) & ~(cp < 2)), np.array(sorted(pools[i])))
    H = idx[e0 + 1:]; C = D.cash_d[e0 + 1:]; items = []
    names = {'L-093/C1': '可转债双低 20 只（原样）', 'L-093/C2': '双低 + 价格≥90、正股≥2 元', 'L-137/X4': 'BS 模型偏离 + 双低排名平均（L-139 前推规则）'}
    rng = np.random.default_rng(20261222); picks_out = {}
    for q, (id, rule) in enumerate(R.items()):
        P = sched(rule); s, turn, nh = net(P); y = years(dates[0], dates[-1])
        c2, _, _ = net(P, .003); lg, _, _ = net(sched(rule, 1)); post, _, _ = net(sched(RP[id])); nc, _, _ = net(sched(RP[id]), ret=D.coupfree)
        sm, _, _ = net(sched(rule, same=True)); sm = sm[1:] if len(sm) > len(s) else sm
        E = ew([(i + 1, base[i][q]) for i in me]); lgpost, _, _ = net(sched(RP[id], 1, D.elig_post))
        lead, _, _ = net([(i + 1, rule[k]) for k, i in enumerate(me)], 0.0)
        S = stats(dates, s, C); HB = stats(dates, H, C); score = judge(S, HB); score = score['d_cagr'] - score['d_mdd']
        # 安慰剂：同资格池随机 20 只，同成本；另给零成本版本
        def rnd(kap, n):
            o = []
            for _ in range(n):
                z = stats(dates, net([(i + 1, rng.choice(base[i][q], min(20, len(base[i][q])), replace=False)) for i in me], kap)[0], C)
                j = judge(z, HB); o.append((j['d_cagr'] - j['d_mdd'], z['cagr']))
            return np.array(o)
        o1 = rnd(.0015, 1000); o0 = rnd(0.0, 1000); p = (1 + (o1[:, 0] >= score).sum()) / 1001
        S0 = stats(dates, lead, C); j0 = judge(S0, HB); p0 = (1 + (o0[:, 0] >= j0['d_cagr'] - j0['d_mdd']).sum()) / 1001
        pc0 = (1 + (o0[:, 1] >= S0['cagr']).sum()) / 1001
        LG, EWs = stats(dates, lg, C), stats(dates, E, C)
        ex = dict(orig_rule_posthoc_eligibility=stats(dates, post, C), orig_rule_no_coupon=stats(dates, nc, C),
                  same_day_close=stats(D.dates[me[0] + 1:], sm, C) if len(sm) == len(C) else None,
                  delay1_vs_equal_weight=judge(LG, EWs), delay1_post=stats(dates, lgpost, C),
                  excess_retained_after_1m_delay_vs_index=(LG['cagr'] - HB['cagr']) / (S['cagr'] - HB['cagr']),
                  excess_retained_after_1m_delay_vs_ew=(LG['cagr'] - EWs['cagr']) / (S['cagr'] - EWs['cagr']),
                  placebo_zero_cost_p=p0, placebo_zero_cost_p_cagr=pc0, random_median_cagr=float(np.median(o1[:, 1])),
                  random_median_cagr_zero_cost=float(np.median(o0[:, 1])), pool_mean=float(np.mean([len(base[i][q]) for i in me])),
                  credit_events_held=[D.lst[D.codes[j]]['SECURITY_NAME_ABBR'] for j in sorted({int(j) for r in rule for j in r}) if D.codes[j] in D.term_info or D.lst[D.codes[j]]['SECURITY_NAME_ABBR'] in ('普利转退', '岭南转债', '正邦转债', '中装转2', '东时转债', '龙大转债')],
                  years={str(Y): [seg(dates, s, H, C, f'{Y-1}-12-31' if Y > 2018 else None, f'{Y}-12-31')[k] for k in ('cagr', 'bench_cagr')] for Y in range(2018, 2027)})
        items.append(report(id, names[id], dates, s, H, C, '中证转债指数 000832', alts={'同资格池等权（同成本）': E, '沪深300全收益': h3[e0 + 1:]},
                            cost2x=c2, delay=lg, placebo=p, turnover=float(turn[1:].sum() / 2 / y), half='2022-06-30',
                            notes='月末排序、次月首个交易日收盘成交；资格只用当时已公告的赎回 / 到期 / 摘牌日；安慰剂 = 同池随机 20 只 1000 次（截面选择不适用循环平移）；delay_1 = 名单晚一个月；数据止于 2026-11-27。', extra=ex))
        picks_out[id] = [[D.dates[i], D.dates[i + 1], [D.codes[j] for j in nm]] for i, nm in zip(me, rule)]
        a = {k: v for k, v in ex.items() if k not in ('years',)}; print(json.dumps(a, ensure_ascii=False, default=float)[:1500])
    save('s1', items); json.dump(picks_out, open(OUT + 's1_picks.json', 'w')); print(time.time() - t0)
