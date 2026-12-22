"""「对同最大回撤的恒定仓位」多出多少年化：恒定 x 标普 + (1−x) 3 个月国库券，x 二分到按日最大回撤与策略相同。
主口径：与策略同一批调仓日、同费率；另列每天免费调回（audit/CROSS-cn.md 第 1 节算法）。x 是事后才知道的，只作参考，不参与达标判定。"""
import sys; from pathlib import Path; sys.path.insert(0, str(Path(__file__).resolve().parent))
from common import *
M = Mkt(); PR = Path('/private/tmp/bwrb/series'); mf = np.nan_to_num(mf_daily(M))
def load(id):
    f = HERE / 'series' / f"{id.replace('/', '_')}.csv"; f = f if f.exists() else PR / f.name
    return pd.read_csv(f, parse_dates=['date']).set_index('date')
def solve(run, target):
    lo, hi = 0.0, 1.0
    if mdd(run(1.0)) >= target: return 1.0                     # 满仓也没有这么深
    for _ in range(60):
        x = (lo + hi) / 2; lo, hi = (x, hi) if mdd(run(x)) > target else (lo, x)
    return lo
def one(id, rate, nth, seg=None, sleeve=False):
    x = load(id); s = x.strategy.to_numpy()
    if seg: k = max(x.index.searchsorted(pd.Timestamp(seg)) - 1, 0); x = x.iloc[k:]; s = x.strategy.to_numpy() / x.strategy.iloc[0]
    d = x.index; a, e = M.d.searchsorted(d[0]), M.d.searchsorted(d[-1]); assert (M.d[a:e + 1] == d).all()
    ex = [a] + [M.day(m, nth) for m in pd.period_range(d[0].to_period('M'), d[-1].to_period('M'), freq='M') if a < M.day(m, nth) < e]
    R = np.column_stack([M.eq[:, 0], mf]) if sleeve else M.eq; bk = Book(M.d, R, M.c, np.array(ex), e, rate)
    mk = lambda w: bk.run(np.tile([w, min(.15, 1 - w)], (len(ex), 1))) if sleeve else bk.run(np.full(len(ex), w))
    q, c = M.eq[a + 1:e + 1, 0], M.c[a + 1:e + 1]; free = lambda w: np.cumprod(np.r_[1, 1 + w * q + (1 - w) * c])
    S = stats(s, d); o = dict(id=id, window=[str(d[0].date()), str(d[-1].date())], strategy_cagr=S['cagr'], strategy_mdd=S['mdd'])
    for nm, f in (('monthly', mk),) + ((() if sleeve else (('daily_free', free),))):
        w = solve(f, S['mdd']); z = stats(f(w), d); o[nm] = dict(weight=w, cagr=z['cagr'], mdd=z['mdd'], excess_cagr=S['cagr'] - z['cagr'])
    return o
OUT = []
for id, r, n, late in (('L-078/R1-1973', .0005, 1, '2011-01-01'), ('L-078/R2', .0005, 1, '2010-01-01'), ('L-007/v2.2', .001, 3, '2011-01-01'), ('L-027/MA10-100-70', .0005, 1, '2011-01-01'),
                       ('L-027/MA10', .0005, 1, '2011-01-01'), ('SPEC-CAP80', .001, 3, '2011-01-01'), ('L-078/E1', .0005, 1, '2010-01-01'), ('L-077/K2', .0005, 1, '2010-01-01')):
    for sg in (None, late):
        o = one(id, r, n, sg); o['segment'] = 'full' if sg is None else late[:4] + '+'; OUT.append(o)
    if id in ('L-078/R2', 'L-078/E1'): o = one(id, r, n, None, True); o['segment'] = 'full，对照也放 15% 管理期货'; OUT.append(o)
for o in OUT:
    m, f = o['monthly'], o.get('daily_free'); print(f"{o['id']:18s} {o['segment']:20s} 策略 {o['strategy_cagr']*100:.2f}/{o['strategy_mdd']*100:.2f} | 恒定 {m['weight']*100:.1f}% → {m['cagr']*100:.2f}/{m['mdd']*100:.2f} 多 {m['excess_cagr']*100:+.2f}" + (f" | 每天免费 {f['weight']*100:.1f}% 多 {f['excess_cagr']*100:+.2f}" if f else ''))
json.dump([{k: ({a: round(b, 6) for a, b in v.items()} if isinstance(v, dict) else round(v, 6) if isinstance(v, float) else v) for k, v in o.items()} for o in OUT], open(HERE / 'equal_mdd.json', 'w'), ensure_ascii=False, indent=1)
