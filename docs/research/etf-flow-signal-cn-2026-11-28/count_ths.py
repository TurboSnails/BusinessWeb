"""L-059 调研：用同花顺「宽基 / 全市场 ETF 申购净流入」日序列数大额净申购事件（只计数，不算任何事后收益）。

定义在运行前写定（2026-11-28），见 SCOPE.md 第五节：
  F_t   宽基 ETF 日净流入（亿元，同花顺 broad_etf_total_net_buy_flow_amount）
  I_t   沪深 300 价格指数收盘（中证官网，复用 data-raw/lowvol-core-cn/raw/perf-000300-full-*.json）
  z_t   = (F_t - mean(F_{t-250..t-1})) / sd(F_{t-250..t-1})，需满 250 个前值
  F5_t  = F_{t-4} + ... + F_t；z5_t 用 F5 在 t-254..t-5 的 250 个值（不与当前 5 日重叠）
  D1  大额净申购日：F_t > 0 且 z_t >= 3
  D2  逆势大额申购日：D1 且 I_t / I_{t-1} - 1 <= -1%
  W1  大额 5 日净申购：F5_t > 0 且 z5_t >= 3
  W2  逆势（回调中）：W1 且 I_t <= 0.90 * max(I_{t-249..t})
  W2b 逆势（急跌中）：W1 且 I_t / I_{t-5} - 1 <= -3%
  R1  大额 5 日净赎回：F5_t < 0 且 z5_t <= -3
  事件段：触发日之间间隔 >= 20 个交易日记为新的一段（段首为第一次触发日）
只输出计数与日期；不读取、不计算触发日之后的任何价格。
用法：python3 -I count_ths.py <ths_broad.json> <ths_all.json> <lowvol raw dir> <out.json>
"""
import json, sys, statistics, glob, datetime as D, collections

def load_ths(f):
    j = json.load(open(f))
    tr = j['data']['time_range']; v = j['data']['data'][0]['values'][0]['values']
    out = {}
    for t, x in zip(tr, v):
        d = D.datetime.fromtimestamp(int(t) + 8 * 3600, D.UTC).date().isoformat()
        out[d] = None if x in (None, '') else float(x) / 1e8
    return out

def load_idx(dirp):
    m = {}
    for f in sorted(glob.glob(dirp + '/perf-000300-full-*.json')):
        rows = json.load(open(f))['data']
        start = min(r['tradeDate'] for r in rows)
        for r in rows:
            if r['tradeDate'] == start and start.endswith('0101'):
                continue  # 接口在查询起始日补的假行
            d = f"{r['tradeDate'][:4]}-{r['tradeDate'][4:6]}-{r['tradeDate'][6:]}"
            if r['close'] and d >= '2005-01-01':
                m[d] = float(r['close'])
    return m

def zs(series, i, back, lag):
    w = series[i - lag - back + 1: i - lag + 1]
    if len(w) < back or any(x is None for x in w):
        return None
    sd = statistics.pstdev(w)
    return None if sd == 0 else (series[i] - statistics.fmean(w)) / sd

def episodes(days, all_dates):
    pos = {d: k for k, d in enumerate(all_dates)}
    eps, last = [], None
    for d in days:
        if last is None or pos[d] - pos[last] >= 20:
            eps.append(d)
        last = d
    return eps

def main(fb, fa, idxdir, out):
    broad = load_ths(fb); allf = load_ths(fa); idx = load_idx(idxdir)
    dates = sorted(d for d in broad if d in idx and broad[d] is not None)
    missing_idx = sorted(d for d in broad if d not in idx)
    F = [broad[d] for d in dates]; I = [idx[d] for d in dates]
    F5 = [None] * len(F)
    for i in range(4, len(F)):
        F5[i] = sum(F[i - 4:i + 1])
    trig = collections.defaultdict(list)
    for i, d in enumerate(dates):
        z = zs(F, i, 250, 1) if i >= 250 else None
        z5 = zs(F5, i, 250, 5) if i >= 259 else None
        r1 = I[i] / I[i - 1] - 1 if i >= 1 else None
        r5 = I[i] / I[i - 5] - 1 if i >= 5 else None
        dd = I[i] / max(I[max(0, i - 249):i + 1]) - 1 if i >= 249 else None
        if z is not None and F[i] > 0 and z >= 3:
            trig['D1'].append(d)
            if r1 is not None and r1 <= -0.01:
                trig['D2'].append(d)
        if z5 is not None and F5[i] > 0 and z5 >= 3:
            trig['W1'].append(d)
            if dd is not None and dd <= -0.10:
                trig['W2'].append(d)
            if r5 is not None and r5 <= -0.03:
                trig['W2b'].append(d)
        if z5 is not None and F5[i] < 0 and z5 <= -3:
            trig['R1'].append(d)
    # 逆势占比：净流入日里指数下跌的比例（全部日子，按年）
    contra = collections.defaultdict(lambda: [0, 0])
    for i in range(1, len(dates)):
        if F[i] > 0:
            y = dates[i][:4]; contra[y][1] += 1
            if I[i] < I[i - 1]:
                contra[y][0] += 1
    res = {'first_date': dates[0], 'last_date': dates[-1], 'n_days': len(dates),
           'ths_dates_without_index': missing_idx[:20], 'n_ths_dates_without_index': len(missing_idx),
           'first_z_date': dates[250], 'first_z5_date': dates[259], 'defs': {}}
    def per(lst):
        c = collections.Counter(d[:4] for d in lst)
        return dict(sorted(c.items()))
    def seg(lst):
        return {'2006-07..2013': sum(1 for d in lst if d < '2014-01-01'),
                '2014-01..2023-10': sum(1 for d in lst if '2014-01-01' <= d <= '2023-10-31'),
                '2023-11..': sum(1 for d in lst if d >= '2023-11-01')}
    for k, lst in trig.items():
        eps = episodes(lst, dates)
        res['defs'][k] = {'days': len(lst), 'days_by_year': per(lst), 'episodes': len(eps),
                          'episodes_by_year': per(eps), 'episodes_by_segment': seg(eps),
                          'days_by_segment': seg(lst), 'episode_starts': eps}
    res['contra_share_by_year'] = {y: {'down_days_with_inflow': a, 'inflow_days': b, 'share': round(a / b, 3)}
                                   for y, (a, b) in sorted(contra.items())}
    # 年度净流入合计（亿元）：规模参照
    yr = collections.defaultdict(lambda: [0.0, 0.0])
    for d in dates:
        yr[d[:4]][0] += broad[d]; yr[d[:4]][1] += allf.get(d) or 0.0
    res['annual_sum_yi'] = {y: {'broad': round(a), 'all': round(b)} for y, (a, b) in sorted(yr.items())}
    json.dump(res, open(out, 'w'), ensure_ascii=False, indent=1)
    for k in ['D1', 'D2', 'W1', 'W2', 'W2b', 'R1']:
        v = res['defs'].get(k, {})
        print(k, 'days', v.get('days'), 'episodes', v.get('episodes'), v.get('episodes_by_segment'))
        print('   eps/yr', v.get('episodes_by_year'))

if __name__ == '__main__':
    main(*sys.argv[1:5])
