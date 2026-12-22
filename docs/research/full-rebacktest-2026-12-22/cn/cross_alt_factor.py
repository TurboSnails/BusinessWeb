"""质询 alt 第 5 项（因子）：抽两个月末，自己重算 cn_multi4 的打分与名单，和 alt 的名单比；再查退市股去向。只读 2023-10-31 及以前。输出 cross-alt-factor.json。
规则（L-043）：净利 SUE、营收 SUE、20 日换手波动（负向）、TTM 盈利 / 总市值；各自 MAD 缩尾后标准化，至少两项取平均；池 = 当日有行情、上市约 120 个交易日、流通市值不在最小 30%；取前 20%。"""
import json, os
import numpy as np, pandas as pd, pyarrow.parquet as pq
H = os.path.dirname(os.path.abspath(__file__)); FD = os.path.abspath(H + '/../../../../research-py/factor-data/cn/'); CUT = pd.Timestamp('2023-10-31')
dump = json.load(open('/private/tmp/bwrb/alt/out/s7_dump_cn.json')); R = {}; sec = pd.read_parquet(FD + '/securities.parquet').drop_duplicates('code').set_index('code')
fin = pq.read_table(FD + '/fin_pit.parquet', columns=['code', 'report_period', 'period_start', 'item', 'value', 'announce_date', 'avail_date', 'version'], filters=[('item', 'in', ['net_income_parent', 'revenue']), ('avail_date', '<=', CUT)]).to_pandas()
fin = fin[fin.report_period.dt.is_quarter_end & (fin.period_start.isna() | (fin.period_start.dt.month == 1))]
for day, info in dump.items():
    t = pd.Timestamp(day); assert t <= CUT
    p = pq.read_table(FD + '/prices.parquet', columns=['date', 'code', 'close', 'open_adj', 'turnover', 'mcap_float', 'mcap_total'], filters=[('date', '>=', t - pd.Timedelta(days=60)), ('date', '<=', t)]).to_pandas(); cal = np.sort(p.date.unique())[-20:]
    td = p[p.date == t].set_index('code'); td = td[td.close.notna() & td.open_adj.notna() & td.mcap_float.notna()]; age = (t - pd.to_datetime(sec.list_date.reindex(td.index))).dt.days; td = td[age >= 175]; td = td[td.mcap_float > td.mcap_float.quantile(.30)]
    f = fin[(fin.avail_date <= t) & fin.code.isin(td.index)].sort_values(['avail_date', 'version'], kind='stable').drop_duplicates(['code', 'report_period', 'item'], keep='last'); late = int((f.announce_date >= t).sum())
    def mat(it): m = f[f.item == it].pivot(index='code', columns='report_period', values='value'); return m.reindex(columns=pd.date_range('1998-03-31', t, freq='QE'))
    def sue(Y):
        S = Y.copy(); q = Y.columns.quarter; prev = Y.shift(1, axis=1); S.loc[:, q != 1] = (Y - prev).loc[:, q != 1]; D = S - S.shift(4, axis=1); out = {}
        for c in Y.index:
            v = Y.loc[c].values; k = np.flatnonzero(np.isfinite(v[-3:])); 
            if not len(k): continue
            L = len(v) - 3 + k[-1]
            if (t - Y.columns[L]).days > 200: continue
            w = D.loc[c].values[max(0, L - 7):L + 1]; g = w[np.isfinite(w)]
            if len(g) >= 4 and g.std(ddof=1) > 0 and np.isfinite(w[-1]): out[c] = w[-1] / g.std(ddof=1)
        return pd.Series(out)
    def ttm(Y):
        out = {}
        for c in Y.index:
            v = Y.loc[c].values; k = np.flatnonzero(np.isfinite(v[-5:])); 
            if not len(k): continue
            L = len(v) - 5 + k[-1]; q = Y.columns[L].quarter; x = v[L] if q == 4 else v[L] + v[L - q] - v[L - 4]
            if np.isfinite(x): out[c] = x
        return pd.Series(out)
    N, V = mat('net_income_parent'), mat('revenue'); tv = p[p.date.isin(cal)].pivot(index='code', columns='date', values='turnover'); tv = tv.std(axis=1).where(tv.notna().sum(axis=1) >= 15)
    def z(x, sg=1):
        x = x.reindex(td.index).astype(float); m = x.median(); s = 1.4826 * (x - m).abs().median(); x = x.clip(m - 5 * s, m + 5 * s) if s > 0 else x; return sg * (x - x.mean()) / x.std(ddof=0)
    Z = pd.concat([z(sue(N)), z(sue(V)), z(tv, -1), z(ttm(N) / td.mcap_total)], axis=1); sc = Z.mean(axis=1).where(Z.notna().sum(axis=1) >= 2).dropna(); n = int(np.floor(.2 * len(sc) + .5)); mine = set(sc.sort_values(ascending=False).index[:n]); al = set(info['names'])
    R[day] = dict(我的只数=n, alt只数=len(al), 重合=len(mine & al), 重合率=round(len(mine & al) / max(n, len(al)), 4), 当天或之后公告却用到的财报行=late); print(day, R[day])
# 退市股：最后成交价与退市日的间隔、有没有还没退市就从行情里消失
d = sec[pd.to_datetime(sec.delist_date) <= CUT]; d = d[pd.to_datetime(d.delist_date) >= '2005-01-01']; q = pq.read_table(FD + '/prices.parquet', columns=['date', 'code', 'close'], filters=[('code', 'in', list(d.index)), ('date', '<=', CUT)]).to_pandas().dropna(); g = q.sort_values('date').groupby('code'); last = g.date.last(); px = g.close.last()
x = pd.DataFrame(dict(name=d.name, delist=pd.to_datetime(d.delist_date), last=last, px=px)); x['gap'] = (x.delist - x['last']).dt.days; R['退市股'] = dict(只数=len(x), 有行情=int(x.px.notna().sum()), 最后价中位=float(x.px.median()), 最后价大于5元=int((x.px > 5).sum()), 间隔天数分位=x.gap.quantile([0, .5, .9, 1]).tolist(), 最后价大于5元例子=x[x.px > 5].sort_values('px', ascending=False).head(12)[['name', 'delist', 'px', 'gap']].astype(str).values.tolist())
print(json.dumps(R['退市股'], ensure_ascii=False)); json.dump(R, open(H + '/cross-alt-factor.json', 'w'), ensure_ascii=False, indent=1)
