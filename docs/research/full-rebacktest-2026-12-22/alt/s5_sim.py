import sys; sys.path.insert(0, "/Users/hassan/WorkSpace/workspace/gupiaoWS/BusinessWeb/docs/research/full-rebacktest-2026-12-22/alt")
"""L-104（20 国）、L-133（10 国）、合并 30 国：五月卖出半仓。MSCI 含毛股息美元月末点位，只在 /private/tmp 处理，不写进仓库。"""
from lib import *
from itertools import combinations
import hashlib
M = '/private/tmp/bwrb/msci-root/.local/'; A20 = [m['market'] for m in json.load(open(RES + 'sell-in-may-intl-2026-11-30/inputs-manifest.json'))['markets']]
MK = json.load(open(RES + 'options-calendar-frontier-2026-12-06/spec-markets.json'))['markets']
def lv(p):
    x = json.load(open(p))['indexes']['INDEX_LEVELS']; s = pd.Series({str(q['calc_date']): float(q['level_eod']) for q in x if str(q['calc_date']) <= '20261031'}); s.index = pd.PeriodIndex(pd.to_datetime(s.index), freq='M'); return s
def load():
    X = {}; f = M + 'sell-in-may-intl/'
    for m in A20: X[m] = lv(f + m.replace(' ', '') + '_GRTR_USD.json')
    for k in MK: X[k['name']] = lv(M + f"l133/msci/{k['code']}_GRTR_USD.json")
    D = pd.DataFrame(X); D = D[(D.index >= '2000-12') & (D.index <= '2026-10')]; assert D.notna().all().all() and len(D) == 311, D.isna().sum()[D.isna().sum() > 0]; return D
fr = json.load(open(RES + 'options-calendar-frontier-2026-12-06/inputs-fred.json'))
def summer(mon, S): return np.where(np.isin(mon, S), .5, 1.0)
def strat(R, c, w, k):
    """R: T x n；原规则成本 = k*|目标权重变化|，满仓起步不计建仓；另给漂移版。"""
    dw = np.abs(np.diff(np.r_[1.0, w])); return w[:, None] * R + (1 - w)[:, None] * c[:, None] - k * dw[:, None]
def fast(x):
    n = np.cumprod(1 + x, 0); n = np.concatenate([np.ones((1,) + n.shape[1:]), n]); return n[-1] ** (12 / len(x)) - 1, (n / np.maximum.accumulate(n, 0) - 1).min(0)
if __name__ == '__main__':
    L = load(); R = (L.values[1:] / L.values[:-1] - 1); per = L.index[1:]; mon = per.month.values
    t = fr.get('TB3MS') or json.load(open(RES + 'sell-in-may-intl-2026-11-30/inputs-fred.json'))['TB3MS']; t = {k[:7]: float(v) for k, v in (t.items() if isinstance(t, dict) else t)}
    c = np.array([t[str(p - 1)] for p in per]) / 1200; dates = [L.index[0].to_timestamp('M').normalize()] + [p.to_timestamp('M').normalize() for p in per]
    S = [5, 6, 7, 8, 9, 10]; w = summer(mon, S); w1 = summer(mon, [6, 7, 8, 9, 10, 11]); items = []
    grp = {'L-104/EW20': ('20 国等权（L-104）', list(range(20)), 12), 'L-133/EW10': ('10 国等权（L-133）', list(range(20, 30)), 6), 'L-104+133/EW30': ('30 国等权合并', list(range(30)), 18)}
    combos = list(combinations(range(1, 13), 6))
    for id, (nm, ix, X) in grp.items():
        r = R[:, ix]; h = r.mean(1); s = strat(h[:, None], c, w, .001)[:, 0]; s2 = strat(h[:, None], c, w, .002)[:, 0]; sl = strat(h[:, None], c, w1, .001)[:, 0]
        b_c, b_m = fast(h[:, None]); W = np.array([summer(mon, q) for q in combos]).T
        dW = np.abs(np.diff(np.vstack([np.ones((1, W.shape[1])), W]), axis=0)); P = W * h[:, None] + (1 - W) * c[:, None] - .001 * dW; pc, pm = fast(P); sc = (pc - b_c) - (-pm + b_m)
        me = combos.index(tuple(S)); p = float((sc >= sc[me] - 1e-12).mean()); pMDD = float((pm >= pm[me] - 1e-12).mean())
        cs, ms = fast(strat(r, c, w, .001)); ch, mh = fast(r); ca, ma = fast(.75 * r + .25 * c[:, None])
        user = ((cs - ch) > (-ms + mh)) & (cs - ch >= -.01); spec = (ms - mh >= .10) & (cs >= ch - .01) & (cs > ca)
        # 每月调回等权的真实换手（漂移 + 半仓切换）
        cur = np.zeros(len(ix)); to = []; rb = np.zeros(len(ix)); tb = []
        for q in range(len(r)):
            g = w[q] / len(ix); to.append(np.abs(g - cur).sum()); v = g * (1 + r[q]); cur = v / (v.sum() + (1 - w[q]) * (1 + c[q])); gb = 1 / len(ix); tb.append(np.abs(gb - rb).sum()); v = gb * (1 + r[q]); rb = v / v.sum()
        real_s = (1 + w * h + (1 - w) * c) * (1 - .001 * np.array(to)) - 1; real_b = (1 + h) * (1 - .001 * np.array(tb)) - 1
        ex = dict(markets=len(ix), pass_user_rule=int(user.sum()), pass_spec_D1D3=int(spec.sum()), spec_threshold=X, permutation_p_mdd=pMDD, real_turnover_cost=judge(stats(dates, real_s, c), stats(dates, real_b, c)),
                  per_market=[dict(m=L.columns[i], d_cagr=float(cs[k] - ch[k]), d_mdd=float(-ms[k] + mh[k]), h_cagr=float(ch[k]), h_mdd=float(mh[k]), user=bool(user[k]), spec=bool(spec[k])) for k, i in enumerate(ix)],
                  winter_minus_summer_monthly=float((h - c)[~np.isin(mon, S)].mean() - (h - c)[np.isin(mon, S)].mean()), after_2012_05=seg(dates, s, h, c, '2012-04-30', None), after_2017=seg(dates, s, h, c, '2016-12-31', None), user_count_2015=int((lambda a, b: ((a[0] - b[0]) > (-a[1] + b[1])) & (a[0] - b[0] >= -.01))(fast(strat(r, c, w, .001)[per >= '2015-01']), fast(r[per >= '2015-01'])).sum()))
        items.append(report(id, '五月卖出半仓（5–10 月半仓）· ' + nm, dates, s, h, c, '同一批国家等权一直持有（美元含息）', freq='M', weight=w, cost2x=s2, delay=sl, placebo=p, turnover=1.0, block=6, series_dir='/private/tmp/bwrb/series/', half='2013-11-30', extra=ex,
                            notes='MSCI 许可序列，净值只存 /private/tmp/bwrb/series/；placebo = 12 选 6 全部 924 种半仓月份组合（比循环平移更严）；回撤只有月末口径；月末调仓按同月末点位。delay_1 = 6–11 月半仓。'))
        print({k: v for k, v in ex.items() if k not in ('per_market',)}, {k: v for k, v in items[-1]['same_exposure'].items()})
    save('s5', items)
