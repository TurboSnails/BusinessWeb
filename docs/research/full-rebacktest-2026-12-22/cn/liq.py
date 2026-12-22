"""L-047 C1 跌停潮半仓。个股日线只读 2023-10-31 及以前（factorlab 锁箱），读入时就过滤。"""
import sys, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from lib import *
import pyarrow.parquet as pq, pyarrow.compute as pc, pyarrow as pa
LOCK = pd.Timestamp('2023-10-31'); FD = f'{REPO}/research-py/factor-data/cn'; AGG = '/private/tmp/bwrb/cn/l047_agg_v2.parquet'
def aggregate():
    """全市场每日：前一日流通市值加权收益、跌停占比、样本数。
    收益样本：非 ST、上市满 60 个交易日，停牌股按停牌前市值留在组合里、收益记 0，复牌当天一次性计入（第二轮质询后改正；
    冻结版在停牌期把它剔除、复牌日又加回来，这样的组合没法持有，年化偏高约 0.7 个百分点）。跌停占比样本：当日有成交的股票，不变。"""
    if os.path.exists(AGG): return pd.read_parquet(AGG)
    f = pq.ParquetFile(f'{FD}/prices.parquet'); tb = []
    for i in range(f.metadata.num_row_groups):
        t = f.read_row_group(i, columns=['date', 'code', 'close_adj', 'mcap_float', 'limit_down', 'is_st', 'volume'])
        tb.append(t.filter(pc.less_equal(t['date'], pa.scalar(LOCK.to_pydatetime(), t.schema.field('date').type))))
    d = pa.concat_tables(tb).to_pandas(); assert d.date.max() <= LOCK
    d = d.sort_values(['code', 'date'], kind='stable'); g = d.groupby('code', sort=False)
    d['r'] = d.close_adj / g.close_adj.shift(1) - 1; d['mc'] = g.mcap_float.shift(1); d['n'] = g.cumcount()
    s = pd.read_parquet(f'{FD}/securities.parquet')[['code', 'list_date']]; ld = d.code.map(s.drop_duplicates('code').set_index('code').list_date)
    cal = pd.DatetimeIndex(np.sort(d.date.unique())); old = ld < pd.Timestamp('2004-10-01')           # 数据起点前已上市满 60 日的老股
    seasoned = old.values | (cal.searchsorted(d.date.values) - cal.searchsorted(ld.fillna(pd.Timestamp('1990-01-01')).values) >= 60)
    u = d[(~d.is_st.astype(bool)) & (d.volume > 0) & seasoned]
    ld_share = u.groupby('date').limit_down.mean(); n = u.groupby('date').size()
    d['i'] = cal.searchsorted(d.date.values); wide = lambda c: d.pivot(index='i', columns='code', values=c)
    C, K, ST = wide('close_adj'), wide('mcap_float').ffill().shift(1).values, d.assign(z=d.is_st.astype(float)).pivot(index='i', columns='code', values='z').ffill().values
    I = np.arange(len(cal))[:, None]; alive = I <= d.groupby('code').i.max().reindex(C.columns).values                      # 最后一个价格之前
    ld_ = s.drop_duplicates('code').set_index('code').list_date.reindex(C.columns).fillna(pd.Timestamp('1990-01-01')); C = C.ffill(); R = (C / C.shift(1) - 1).values
    ok = alive & ((I - cal.searchsorted(ld_.values) >= 60) | (ld_ < pd.Timestamp('2004-10-01')).values) & (ST == 0) & np.isfinite(R) & (K > 0)
    m = pd.Series(np.where(ok, R * K, 0).sum(1) / np.where(ok, K, 0).sum(1), cal)
    o = pd.DataFrame({'M': m, 'LD': ld_share, 'n': n}); o.to_parquet(AGG); return o
def state(LD, thr=.05, hold=20, lag=1):
    """t 日收盘触发 → t+lag 日收盘调到半仓，持续到最后一次触发后 hold 个交易日。返回每日收盘后的仓位。"""
    x = LD.values >= thr; last = -10 ** 9; s = np.ones(len(x))
    for t in range(len(x)):
        if x[t]: last = t
        s[t] = .5 if t - last < hold else 1.0
    return pd.Series(np.r_[np.ones(lag), s[:-lag]], LD.index)
def run_all():
    a = aggregate(); a = a[a.index <= pd.Timestamp(CUT[0])]; ix = a.index; dates, prev = window(ix, '2006-01-04', '2023-10-31'); yrs = (dates[-1] - prev).days / 365.25
    R = a.M.reindex(dates).fillna(0).values[:, None]; fb = 1 + R[:, 0]; fb = fb.copy(); fb[0] *= 1 - C_ETF
    def run(c=C_ETF, rate=CASH, lag=1, shift=None, thr=.05, hold=20):
        s = state(a.LD, thr, hold, lag); w0 = np.array([s[prev]]); w = s.reindex(dates).values[:, None]
        if shift is not None: w = np.stack([np.roll(w, k, 0) for k in shift]); w0 = w[:, 0] * 0 + 1
        tr = np.concatenate([np.abs(w[..., :1, 0] - (w0 if shift is None else w0[:, :1])) > 0, np.abs(np.diff(w[..., 0], axis=-1)) > 0], -1)
        return port(w, R, cash_leg(dates, prev, rate), c, tr, w0) + (w0,)
    F, X, TO, w0 = run(); same, k = same_exposure(np.vstack([w0, X[:-1]]), R, cash_leg(dates, prev, CASH), dates, prev)
    h = idx('H00300'); f3 = (h / h.shift(1)).reindex(dates).fillna(1).values; tg = a.LD.reindex(dates) >= .05
    ev = []; nav = pd.Series(nav_of(fb)[1:], dates); lt = -99
    for i in np.flatnonzero(tg.values):
        if i - lt > 20: ev.append({'date': str(dates[i].date()), 'LD': round(float(a.LD[dates[i]]), 3), **{f'fwd{n}': round(float(nav.iloc[i + n] / nav.iloc[i] - 1), 4) for n in (5, 20, 60) if i + n < len(nav)}})
        lt = i
    ex = {'variants': {'cash0': cmp2(run(rate=0)[0], fb, dates, prev), 'thr3%': cmp2(run(thr=.03)[0], fb, dates, prev), 'thr10%': cmp2(run(thr=.10)[0], fb, dates, prev), 'hold10': cmp2(run(hold=10)[0], fb, dates, prev), 'hold40': cmp2(run(hold=40)[0], fb, dates, prev), 'cost0.3%': cmp2(run(c=.003)[0], fb, dates, prev)},
          'n_trigger_days': int(tg.sum()), 'events': ev, 'top_LD_days': {str(d.date()): round(float(v), 3) for d, v in a.LD.nlargest(8).items()}, 'fwd20_mean': float(np.mean([e['fwd20'] for e in ev if 'fwd20' in e])), 'fwd20_share_down': float(np.mean([e['fwd20'] < 0 for e in ev if 'fwd20' in e])),
          'corr_M_h300': float(np.corrcoef(R[:, 0], f3 - 1)[0, 1])}
    return [entry('L-047/C1', '跌停占比 ≥5% 后 20 天半仓（标的为全 A 流通市值加权）', dates, prev, F, fb, '全A流通市值加权一直持有', {'沪深300全收益': f3}, same, X[:, 0], TO.sum() / yrs, run(c=2 * C_ETF)[0], run(lag=2)[0], placebo(F, run(shift=shifts(len(dates)))[0], fb, dates, prev), notes='只到 2023-10-31：之后属锁箱，未读。第二轮改正：停牌股按停牌前市值留在组合里', extra=ex)]
if __name__ == '__main__':
    json.dump(run_all(), open('/private/tmp/bwrb/cn/part_liq.json', 'w'), ensure_ascii=False, default=lambda o: o.item())
