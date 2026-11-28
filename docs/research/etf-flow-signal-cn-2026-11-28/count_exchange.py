"""L-059 调研：用交易所份额重建的资金流数事件（只计数，不读取触发日之后的任何价格，不算收益）。

定义写定于运行前（2026-11-28），与 SCOPE.md 第五节一致：
宽基（大盘）
  F_t     全部宽基 ETF 当日净申购额（Σ Δ份额 × 收盘价）；F^SH_t 仅上交所（2016-11-29 前深交所无逐日份额）
  A_t     宽基规模（前一日份额 × 前一日收盘价之和，即当日 aum_prev）
  f5_t    = (F_{t-4}+…+F_t) / A_{t-4}               5 日净申购占期初规模
  X1(k)   f5_t >= k，k ∈ {1%, 2%, 3%, 5%}；主口径 k = 2%
  X2(k)   X1(k) 且 沪深 300 价格 I_t / I_{t-5} - 1 <= -3%     （逆势：急跌中大额申购）
  X3(k)   X1(k) 且 I_t <= 0.90 * max(I_{t-249..t})          （逆势：回调 10% 以上时大额申购）
  Y1(k)   f5_t <= -k                                    （大额净赎回）
  事件段：触发日间隔 >= 20 个交易日记为新的一段
  同时用 F 的 z 分数（与 count_ths.py 的 W1 / W2b 同定义）复算，核对同花顺序列
行业
  每个月最后一个交易日 m，对每个申万一级行业 j（名称映射，见 build_flows.py；风格、宽主题、「混合」类不计）：
  AUM_jm  = 该行业所有 ETF 在 m 的规模之和；flow20_jm = 过去 20 个交易日净申购之和；rel_jm = flow20_jm / 20 日前的规模
  合格：AUM_jm >= 5 亿元
  份额暴增：合格且 rel_jm >= +20%；份额骤降：合格且 rel_jm <= -20%
  统计每月合格行业数、按年的暴增 / 骤降次数
用法：python3 -I count_exchange.py <repo root> <out.json>
"""
import sys, os, csv, gzip, json, glob, collections, statistics, datetime as D

ROOT, OUT = sys.argv[1], sys.argv[2]
DER = os.path.join(ROOT, 'data-raw/etf-flow-signal-cn/derived')

def load_idx():
    m = {}
    for f in sorted(glob.glob(os.path.join(ROOT, 'data-raw/lowvol-core-cn/raw/perf-000300-full-*.json'))):
        rows = json.load(open(f))['data']; st = min(r['tradeDate'] for r in rows)
        for r in rows:
            if r['tradeDate'] == st and st.endswith('0101'):
                continue
            m[f"{r['tradeDate'][:4]}-{r['tradeDate'][4:6]}-{r['tradeDate'][6:]}"] = float(r['close'])
    return m

idx = load_idx()
agg = {}
with open(os.path.join(DER, 'daily-agg.csv')) as fh:
    for r in csv.DictReader(fh):
        agg[r['date']] = {k: float(v) for k, v in r.items() if k != 'date'}
dates = sorted(d for d in agg if d in idx)
missing_idx = [d for d in agg if d not in idx]

def episodes(days):
    p = {d: k for k, d in enumerate(dates)}; eps, last = [], None
    for d in days:
        if last is None or p[d] - p[last] >= 20:
            eps.append(d)
        last = d
    return eps

def seg(lst):
    return {'2012..2013': sum(1 for d in lst if d < '2014-01-01'),
            '2014-01..2023-10': sum(1 for d in lst if '2014-01-01' <= d <= '2023-10-31'),
            '2023-11..': sum(1 for d in lst if d >= '2023-11-01')}

def per_year(lst):
    return dict(sorted(collections.Counter(d[:4] for d in lst).items()))

res = {'dates': [dates[0], dates[-1], len(dates)], 'agg_dates_without_index': missing_idx, 'broad': {}, 'industry': {}}
for scope, fk, ak in [('all', 'broad_flow', 'broad_aum_prev'), ('sh_only', 'broad_sh_flow', 'broad_sh_aum_prev')]:
    F = [agg[d][fk] for d in dates]; A = [agg[d][ak] for d in dates]; I = [idx[d] for d in dates]
    out = {}
    for k in [0.01, 0.02, 0.03, 0.05]:
        t = collections.defaultdict(list)
        for i in range(4, len(dates)):
            if A[i - 4] <= 0:
                continue
            f5 = sum(F[i - 4:i + 1]) / A[i - 4]
            r5 = I[i] / I[i - 5] - 1 if i >= 5 else None
            dd = I[i] / max(I[max(0, i - 249):i + 1]) - 1 if i >= 249 else None
            if f5 >= k:
                t['X1'].append(dates[i])
                if r5 is not None and r5 <= -0.03:
                    t['X2'].append(dates[i])
                if dd is not None and dd <= -0.10:
                    t['X3'].append(dates[i])
            if f5 <= -k:
                t['Y1'].append(dates[i])
        for name in ['X1', 'X2', 'X3', 'Y1']:
            e = episodes(t[name])
            out[f'{name}@{int(k*100)}%'] = {'days': len(t[name]), 'episodes': len(e), 'episodes_by_segment': seg(e),
                                            'episodes_by_year': per_year(e), 'episode_starts': e}
    # z 分数口径（核对同花顺 W1 / W2b）
    F5 = [None] * 4 + [sum(F[i - 4:i + 1]) for i in range(4, len(F))]
    zt = collections.defaultdict(list)
    for i in range(259, len(dates)):
        w = F5[i - 254:i - 4]
        sd = statistics.pstdev(w)
        if sd == 0:
            continue
        z5 = (F5[i] - statistics.fmean(w)) / sd
        if F5[i] > 0 and z5 >= 3:
            zt['W1z'].append(dates[i])
            if I[i] / I[i - 5] - 1 <= -0.03:
                zt['W2bz'].append(dates[i])
    for name in ['W1z', 'W2bz']:
        e = episodes(zt[name])
        out[name] = {'days': len(zt[name]), 'episodes': len(e), 'episodes_by_segment': seg(e), 'episode_starts': e}
    # 规模参照（年末宽基规模，亿元）
    ye = {}
    for d in dates:
        ye[d[:4]] = round(agg[d][ak.replace('_prev', '') if scope == 'all' else ak] / 1e8)
    out['year_end_aum_yi'] = ye
    res['broad'][scope] = out

# 与同花顺宽基序列的相关（重叠期）
def load_ths(f):
    j = json.load(open(f)); tr = j['data']['time_range']; v = j['data']['data'][0]['values'][0]['values']
    return {D.datetime.fromtimestamp(int(t) + 8 * 3600, D.UTC).date().isoformat(): (None if x in (None, '') else float(x)) for t, x in zip(tr, v)}
ths = load_ths(os.path.join(ROOT, 'data-raw/etf-flow-signal-cn/raw/ths/broad_etf_total_net_buy_flow_amount.json'))
def corr(a, b):
    ma, mb = statistics.fmean(a), statistics.fmean(b)
    sa = sum((x - ma) ** 2 for x in a) ** .5; sb = sum((y - mb) ** 2 for y in b) ** .5
    return sum((x - ma) * (y - mb) for x, y in zip(a, b)) / (sa * sb)
cc = {}
for lab, a, b, fk in [('2012-01..2016-11 SH-only vs THS', '2012-01-01', '2016-11-28', 'broad_sh_flow'),
                      ('2016-11-29..2023-10 all vs THS', '2016-11-29', '2023-10-31', 'broad_flow'),
                      ('2023-11..2026-11 all vs THS', '2023-11-01', '2026-11-30', 'broad_flow')]:
    ds = [d for d in dates if a <= d <= b and ths.get(d) is not None]
    if len(ds) > 30:
        x = [agg[d][fk] for d in ds]; y = [ths[d] for d in ds]
        cc[lab] = {'n': len(ds), 'corr_daily': round(corr(x, y), 3), 'sum_exchange_yi': round(sum(x) / 1e8), 'sum_ths_yi': round(sum(y) / 1e8)}
res['corr_vs_ths'] = cc

# 行业
flows = collections.defaultdict(lambda: collections.defaultdict(lambda: [0.0, 0.0, 0.0]))  # date -> sw -> [flow, aum, aum_prev]
with gzip.open(os.path.join(DER, 'flows.csv.gz'), 'rt') as fh:
    for r in csv.DictReader(fh):
        if r['cat'] != '行业主题' or r['sw'] in ('', 'None', '未映射') or '混合' in r['sw']:
            continue
        x = flows[r['date']][r['sw']]
        x[0] += float(r['flow_yuan']); x[1] += float(r['aum_yuan']); x[2] += float(r['aum_prev_yuan'])
fd = sorted(d for d in flows if d in idx)
month_ends = [d for i, d in enumerate(fd) if i + 1 == len(fd) or fd[i + 1][:7] != d[:7]]
pos = {d: i for i, d in enumerate(fd)}
elig_by_month, surge, plunge = {}, [], []
for m in month_ends:
    i = pos[m]
    if i < 20:
        continue
    window = fd[i - 19:i + 1]
    start = fd[i - 19]
    sws = set(flows[m])
    n_el = 0
    for j in sws:
        aum = flows[m][j][1]
        if aum < 5e8:
            continue
        a0 = flows[start][j][2] if j in flows[start] else 0.0
        if a0 <= 0:
            continue
        n_el += 1
        f20 = sum(flows[d][j][0] for d in window if j in flows[d])
        rel = f20 / a0
        if rel >= 0.20:
            surge.append((m, j, round(rel, 3)))
        if rel <= -0.20:
            plunge.append((m, j, round(rel, 3)))
    elig_by_month[m] = n_el
yr = collections.defaultdict(list)
for m, n in elig_by_month.items():
    yr[m[:4]].append(n)
res['industry'] = {
    'eligible_industries_by_year': {y: {'min': min(v), 'median': statistics.median(v), 'max': max(v)} for y, v in sorted(yr.items())},
    'months_with_ge8_eligible': sum(1 for n in elig_by_month.values() if n >= 8),
    'months_with_ge8_eligible_2014_2023_10': sum(1 for m, n in elig_by_month.items() if n >= 8 and '2014-01' <= m[:7] <= '2023-10'),
    'months_with_ge15_eligible_2014_2023_10': sum(1 for m, n in elig_by_month.items() if n >= 15 and '2014-01' <= m[:7] <= '2023-10'),
    'first_month_ge8': next((m for m in sorted(elig_by_month) if elig_by_month[m] >= 8), None),
    'first_month_ge15': next((m for m in sorted(elig_by_month) if elig_by_month[m] >= 15), None),
    'surge_by_year': per_year([s[0] for s in surge]), 'plunge_by_year': per_year([s[0] for s in plunge]),
    'surge_list': surge, 'plunge_n': len(plunge),
    'eligible_by_month': elig_by_month,
}
json.dump(res, open(OUT, 'w'), ensure_ascii=False, indent=1)
for scope in ['all', 'sh_only']:
    for k, v in res['broad'][scope].items():
        if isinstance(v, dict) and 'episodes' in v:
            print(scope, k, 'days', v['days'], 'eps', v['episodes'], v['episodes_by_segment'])
print(res['corr_vs_ths'])
print({k: v for k, v in res['industry'].items() if k not in ('surge_list', 'eligible_by_month')})
