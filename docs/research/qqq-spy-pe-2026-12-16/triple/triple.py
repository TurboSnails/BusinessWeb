"""Three-factor (SPY PE high + QQQ-SPY PE gap high + SPY below SMA) half-hedge study.
Inputs: triple/daily.csv, ../pe.csv, ../prices.csv. Python 3 + numpy only. Fixed design, no tuning."""
import csv
from pathlib import Path
import numpy as np

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
COST = 0.001
WIN, PCT = 120, .80
SPLIT = '2017-01'
YEARS = ('2008', '2020', '2022')


def read(path):
    with open(path, newline='') as f:
        return list(csv.DictReader(f))


def month(d):
    return d[:7]


def add_month(m, k):
    y, mo = int(m[:4]), int(m[5:7]) - 1 + k
    return f'{y + mo // 12:04d}-{mo % 12 + 1:02d}'


def check_contiguous(months):
    assert all(add_month(a, 1) == b for a, b in zip(months, months[1:])), 'months not contiguous'


# ---------- data ----------
daily = read(HERE / 'daily.csv')
d_date = [r['date'] for r in daily]
d_close = np.array([float(r['close']) for r in daily])
d_adj = np.array([float(r['adjclose']) for r in daily])
assert d_date == sorted(set(d_date))
d_idx = {d: i for i, d in enumerate(d_date)}
last_day = {}                      # month -> index of last trading day in daily data
for i, d in enumerate(d_date):
    last_day[month(d)] = i

pe = read(ROOT / 'pe.csv')
pe_m = [month(r['date']) for r in pe]
check_contiguous(pe_m)
pe_spy = np.array([float(r['spy']) for r in pe])
pe_qqq = np.array([float(r['qqq']) for r in pe])
assert (pe_spy > 0).all() and (pe_qqq > 0).all()
gap = np.round(pe_qqq - pe_spy, 8)


def pctile(x):
    """Share of the previous WIN months (current excluded) <= current value; nan if history short."""
    out = np.full(len(x), np.nan)
    for i in range(WIN, len(x)):
        out[i] = (x[i - WIN:i] <= x[i]).mean()
    return out


spy_pct, gap_pct = pctile(pe_spy), pctile(gap)
dual = (spy_pct >= PCT) & (gap_pct >= PCT)          # nan compares False

prices = read(ROOT / 'prices.csv')
p_m = [month(r['date']) for r in prices]
check_contiguous(p_m)
assert p_m[0] == '2006-11' and p_m[-1] == '2026-11'
spy_px = np.array([float(r['spy_adj']) for r in prices])
R_spy = spy_px[1:] / spy_px[:-1] - 1
bill = [r['ff_rf'] for r in prices[1:]]
assert sum(b == '' for b in bill) == 1 and bill[-1] == ''
R_bill = np.array([float(b) for b in bill[:-1]] +
                  [float(prices[-1]['bil_adj']) / float(prices[-2]['bil_adj']) - 1])
RET_M = p_m[1:]                                       # 240 return months 2006-12 .. 2026-11
N = len(RET_M)
assert N == 240
END_DATE = [r['date'] for r in prices[1:]]
ENTRY_DATE = [r['date'] for r in prices[:-1]]
# prices.csv month-end dates must be the last trading day of each month in daily.csv
for r in prices:
    assert d_date[last_day[month(r['date'])]] == r['date'], r['date']
adj_me = np.array([d_adj[d_idx[r['date']]] for r in prices])
adj_err = np.abs((adj_me[1:] / adj_me[:-1] - 1) - R_spy).max()
assert adj_err < 1e-4, adj_err

SIG_M = [add_month(m, -2) for m in RET_M]             # signal month for each return month
pe_pos = {m: i for i, m in enumerate(pe_m)}
sig_i = np.array([pe_pos[m] for m in SIG_M])
assert not np.isnan(spy_pct[sig_i]).any() and not np.isnan(gap_pct[sig_i]).any()


def sma_below(series, day, n):
    """series[day] strictly below SMA(n) of series including day."""
    assert day - n + 1 >= 0
    sma = series[day - n + 1:day + 1].mean()
    return series[day] < sma, sma


def trend_flags(series, n, prev_day=False):
    out = np.zeros(N, bool)
    for k in range(N):
        day = d_idx[ENTRY_DATE[k]] - 1 if prev_day else last_day[SIG_M[k]]
        out[k] = sma_below(series, day, n)[0]
    return out


# ---------- strategies ----------
def simulate(flags=None, w_spy=None):
    w = np.empty((len(flags) if flags is not None else len(w_spy), 2))
    w[:, 0] = 1 - .5 * flags if flags is not None else w_spy
    w[:, 1] = 1 - w[:, 0]
    r = np.column_stack([R, Rb])
    gross = w * (1 + r)
    fac = gross.sum(axis=1)
    before = np.vstack([np.zeros(2), (gross / fac[:, None])[:-1]])
    traded = np.abs(w - before).sum(axis=1)
    net = fac * (1 - traded * COST)
    value = np.r_[1., net.cumprod()]
    mdd = (value / np.maximum.accumulate(value) - 1).min()
    return net - 1, traded, value[-1] ** (12 / len(net)) - 1, mdd, w[:, 0]


DUAL = dual[sig_i]
TR = {'200': trend_flags(d_close, 200), '150': trend_flags(d_close, 150),
      '250': trend_flags(d_close, 250), 'prev': trend_flags(d_close, 200, True),
      'adj': trend_flags(d_adj, 200)}
RULES = {
    'main': DUAL & TR['200'], 'trend_only': TR['200'], 'dual_high_only': DUAL,
    'buy_hold': np.zeros(N, bool),
    's1_main_prevday': DUAL & TR['prev'], 's1_trend_prevday': TR['prev'],
    's2_main_adj': DUAL & TR['adj'], 's2_trend_adj': TR['adj'],
    's3_main_sma150': DUAL & TR['150'], 's3_trend_sma150': TR['150'],
    's3_main_sma250': DUAL & TR['250'], 's3_trend_sma250': TR['250'],
}

SEGS = {'all': np.ones(N, bool),
        'pre2017': np.array([m < SPLIT for m in RET_M]),
        'from2017': np.array([m >= SPLIT for m in RET_M])}
rows, full = [], {}
for seg, sel in SEGS.items():
    R, Rb = R_spy[sel], R_bill[sel]
    idx = np.flatnonzero(sel)
    for name in list(RULES) + ['static_main']:
        if name == 'static_main':
            f = RULES['main'][sel]
            net, tr, cagr, mdd, wspy = simulate(w_spy=np.full(len(f), 1 - .5 * f.mean()))
            f = np.zeros(len(f), bool)
        else:
            f = RULES[name][sel]
            net, tr, cagr, mdd, wspy = simulate(flags=f)
        if seg == 'all':
            full[name] = (net, tr, wspy)
        rows.append(dict(period=seg, strategy=name, months=len(f),
                         start=ENTRY_DATE[idx[0]], end=END_DATE[idx[-1]],
                         cagr=cagr, mdd=mdd, reduced_months=int(f.sum()),
                         reduced_runs=int((f & ~np.r_[False, f[:-1]]).sum()),
                         traded_per_year=tr.sum() * 12 / len(f), avg_spy=wspy.mean(),
                         **{f'ret_{y}': (np.prod([1 + net[j] for j, k in enumerate(idx)
                                                  if RET_M[k][:4] == y]) - 1
                                         if seg == 'all' else '') for y in YEARS}))

# sanity: buy & hold = price ratio less the single opening cost; static avg equals main avg
bh = [r for r in rows if r['period'] == 'all' and r['strategy'] == 'buy_hold'][0]
assert abs((spy_px[-1] / spy_px[0] * (1 - COST)) ** (12 / N) - 1 - bh['cagr']) < 1e-12
for seg in SEGS:
    a = {r['strategy']: r for r in rows if r['period'] == seg}
    assert abs(a['static_main']['avg_spy'] - a['main']['avg_spy']) < 1e-12


# ---------- outputs ----------
def fmt(v):
    if isinstance(v, (bool, np.bool_)):
        return int(v)
    if isinstance(v, (float, np.floating)):
        return '' if np.isnan(v) else f'{v:.10f}'
    return v


def save(name, data):
    with open(HERE / name, 'w', newline='') as f:
        w = csv.DictWriter(f, fieldnames=list(data[0]))
        w.writeheader()
        w.writerows({k: fmt(v) for k, v in r.items()} for r in data)


def fwd(k, h, sel_end):
    """SPY cumulative return over h months starting at entry close of return month k, inside segment."""
    if k + h > sel_end:
        return np.nan
    return np.prod(1 + R_spy[k:k + h]) - 1


monthly = []
for k in range(N):
    monthly.append(dict(return_month=RET_M[k], signal_month=SIG_M[k], signal_date=pe[sig_i[k]]['date'],
                        signal_trade_day=d_date[last_day[SIG_M[k]]], entry_date=ENTRY_DATE[k],
                        end_date=END_DATE[k], spy_pe=pe_spy[sig_i[k]], spy_pe_pct=spy_pct[sig_i[k]],
                        gap=gap[sig_i[k]], gap_pct=gap_pct[sig_i[k]], dual_high=DUAL[k],
                        **{f'below_{t}': TR[t][k] for t in TR},
                        spy_ret=R_spy[k], bill_ret=R_bill[k],
                        **{f'{s}_net': full[s][0][k] for s in ('main', 'trend_only', 'dual_high_only',
                                                               'buy_hold', 'static_main')},
                        main_traded=full['main'][1][k], main_spy_w=full['main'][2][k],
                        spy_fwd12=fwd(k, 12, N)))
save('monthly.csv', monthly)
save('strategies.csv', rows)

# all main-rule trigger signals, including signals whose trade/return is not yet realised
trig = []
main = RULES['main']
for i in range(WIN, len(pe)):
    m = pe_m[i]
    if m not in last_day or not dual[i]:
        continue
    below, sma = sma_below(d_close, last_day[m], 200)
    if not below:
        continue
    k = RET_M.index(add_month(m, 2)) if add_month(m, 2) in RET_M else None
    trade = add_month(m, 1)
    row = dict(signal_date=pe[i]['date'], signal_trade_day=d_date[last_day[m]], spy_pe=pe_spy[i],
               spy_pe_pct=spy_pct[i], gap=gap[i], gap_pct=gap_pct[i], close=d_close[last_day[m]],
               sma200=sma, trade_date=d_date[last_day[trade]] if trade <= p_m[-1] else '',
               action='', return_month='', spy_ret=np.nan, bill_ret=np.nan, main_net=np.nan,
               buy_hold_net=np.nan, spy_fwd3=np.nan, spy_fwd12=np.nan)
    if k is not None:
        prev = main[k - 1] if k > 0 else False
        row.update(action='reduce' if not prev else 'hold', return_month=RET_M[k], spy_ret=R_spy[k],
                   bill_ret=R_bill[k], main_net=full['main'][0][k], buy_hold_net=full['buy_hold'][0][k],
                   spy_fwd3=fwd(k, 3, N), spy_fwd12=fwd(k, 12, N))
    elif row['trade_date']:
        row['action'] = 'reduce (return pending)'
    trig.append(row)
if not trig:
    trig = [dict(signal_date='')]
save('triggers.csv', trig)

# every PE month with full history: valuation percentiles and month-end trend states (incl. latest, unrealised)
sig = []
for i in range(WIN, len(pe)):
    m = pe_m[i]
    if m not in last_day:
        continue
    day = last_day[m]
    sig.append(dict(signal_date=pe[i]['date'], trade_day=d_date[day], spy_pe=pe_spy[i], spy_pe_pct=spy_pct[i],
                    gap=gap[i], gap_pct=gap_pct[i], dual_high=dual[i], close=d_close[day],
                    sma200=sma_below(d_close, day, 200)[1],
                    **{f'below_{n}': sma_below(d_close, day, n)[0] for n in (150, 200, 250)},
                    below_adj200=sma_below(d_adj, day, 200)[0],
                    main_trigger=dual[i] and sma_below(d_close, day, 200)[0]))
save('signals.csv', sig)

# months where any sensitivity variant of the main rule reduces exposure
sens = [dict(return_month=RET_M[k], signal_date=pe[sig_i[k]]['date'], entry_date=ENTRY_DATE[k],
             **{v: RULES[v][k] for v in RULES if v.startswith('s') and '_main_' in v},
             spy_ret=R_spy[k], bill_ret=R_bill[k], spy_fwd12=fwd(k, 12, N))
        for k in range(N) if any(RULES[v][k] for v in RULES if '_main_' in v)]
save('sens_triggers.csv', sens or [dict(return_month='')])

# conditional forward 12m SPY returns among months already below SMA200 (main timing)
cond = []
for seg, sel in SEGS.items():
    idx = np.flatnonzero(sel)
    end = idx[-1] + 1
    for g, mask in (('below_and_dual_high', TR['200'] & DUAL), ('below_not_dual_high', TR['200'] & ~DUAL),
                    ('below_all', TR['200'])):
        ks = [k for k in idx if mask[k]]
        f12 = np.array([fwd(k, 12, end) for k in ks])
        f12 = f12[~np.isnan(f12)]
        cond.append(dict(period=seg, group=g, n_signals=len(ks), n_complete_12m=len(f12),
                         spy_fwd12_mean=f12.mean() if len(f12) else np.nan,
                         spy_fwd12_median=np.median(f12) if len(f12) else np.nan,
                         loss_rate=(f12 < 0).mean() if len(f12) else np.nan))
save('conditional.csv', cond)

# ---------- summary ----------
print(f'daily {d_date[0]}..{d_date[-1]}  max |adjclose ME ret - prices.csv| = {adj_err:.2e}')
print(f'return months {RET_M[0]}..{RET_M[-1]} N={N}; dual-high signal months={int(DUAL.sum())}, '
      f'below200={int(TR["200"].sum())}, main triggers={int(main.sum())}, '
      f'trend-only (below, not dual-high)={int((TR["200"] & ~DUAL).sum())}')
print(f'{"period":9}{"strategy":18}{"CAGR":>8}{"MDD":>8}{"redM":>5}{"runs":>5}{"turn/y":>7}{"avgSPY":>7}'
      f'{"2008":>8}{"2020":>8}{"2022":>8}')
for r in rows:
    ys = ''.join(f'{r[f"ret_{y}"]:8.2%}' if r['period'] == 'all' else ' ' * 8 for y in YEARS)
    print(f'{r["period"]:9}{r["strategy"]:18}{r["cagr"]:8.2%}{r["mdd"]:8.2%}{r["reduced_months"]:5d}'
          f'{r["reduced_runs"]:5d}{r["traded_per_year"]:7.3f}{r["avg_spy"]:7.3f}{ys}')
print('triggers:')
for t in trig:
    print({k: (round(float(v), 4) if isinstance(v, (float, np.floating)) else v) for k, v in t.items()})
print('sensitivity main triggers:')
for r in sens:
    print({k: (round(float(v), 4) if isinstance(v, (float, np.floating)) else v) for k, v in r.items()})
print('latest signals:', [(r['signal_date'], round(float(r['spy_pe_pct']), 3), round(float(r['gap_pct']), 3), bool(r['below_200'])) for r in sig[-3:]])
print('conditional:')
for c in cond:
    print({k: (round(float(v), 4) if isinstance(v, (float, np.floating)) else v) for k, v in c.items()})
