"""Offline joint PE-state analysis. Reuse the first study's alignment, costs and sampler."""
import hashlib
from itertools import product
from pathlib import Path
import sys

import numpy as np
import pandas as pd

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent))
sys.dont_write_bytecode = True
from backtest import ASSETS, SPLIT, align, block_draws, read_monthly, simulate

SCENARIOS = [('main', 120, .80), ('window60', 60, .80), ('both90', 120, .90)]
STATES = ('low', 'normal', 'high')
METRICS = ('spy_ann', 'spy_loss_freq', 'qqq_minus_spy_ann')
HASH = {'pe.csv':'70fe2c26adfab4ce2a627beb3e59c723f4b0aa9b31bc32d58e5b508770de8bc2',
        'prices.csv':'af0d4b1188c8e0b53a8c2397fbec06f3493e565595d40e2273751f435dbcdecc'}


def panel(window, threshold):
    pe = read_monthly('pe.csv')
    pe['gap'] = (pe.qqq-pe.spy).round(8)
    for factor in ('spy', 'gap'):
        rank = pe[factor].rolling(window+1).apply(
            lambda a: (a[:-1] <= a[-1]).mean(), raw=True)
        pe[factor+'_pct'] = rank
        pe[factor+'_state'] = np.select([rank >= threshold, rank <= .2], ['high','low'], 'normal')
    pe['dual_high'] = (pe.spy_state == 'high') & (pe.gap_state == 'high')
    return align(pe)


def runs(mask):
    return np.flatnonzero(mask & ~np.r_[False, mask[:-1]])


def dates(frame, mask):
    ix = np.flatnonzero(mask)
    return dict(n=int(mask.sum()), n_runs=len(runs(mask)),
                first_signal=frame.signal_date.iloc[ix[0]] if ix.size else '',
                last_signal=frame.signal_date.iloc[ix[-1]] if ix.size else '')


def mean(y, mask):
    return dict(zip(METRICS, y[mask].mean(axis=0) if mask.any() else [np.nan]*3))


def bootstrap(y, groups, horizon):
    # Resample the entire calendar, including months outside either group.
    draws = block_draws(len(y), horizon)
    counts = [m[draws].sum(axis=1) for m in groups]
    valid = (counts[0] > 0) & (counts[1] > 0)
    out = dict(valid_boot=int(valid.sum()))
    for j, name in enumerate(METRICS):
        delta, lo, hi = np.nan, np.nan, np.nan
        if all(mask.any() for mask in groups):
            a, b = groups
            delta = y[a,j].mean()-y[b,j].mean()
        if valid.any():
            avgs = [(y[:,j]*m)[draws].sum(axis=1)[valid]/n[valid] for m,n in zip(groups,counts)]
            lo, hi = np.quantile(avgs[0]-avgs[1], [.025,.975])
        out.update({name:delta, name+'_lo':lo, name+'_hi':hi})
    return out


def forecast(frame, context, h, out):
    levels = np.vstack([np.ones(2), (1+frame[['spy','qqq']]).cumprod().values])
    f = (levels[h:]/levels[:-h])**(12/h)-1
    y = np.column_stack([f[:,0], f[:,0]<0, f[:,1]-f[:,0]])
    start = frame.iloc[:len(y)]
    sp, gap = start.spy_state.values, start.gap_state.values
    base = dict(context, horizon=h)
    for s,g in product(STATES, repeat=2):
        sel = (sp==s) & (gap==g)
        out['grid'].append(dict(base, spy_state=s, gap_state=g, **dates(start,sel), **mean(y,sel)))
    groups = [(sp=='high') & (gap=='high'), (sp=='high') & (gap!='high')]
    for label,sel in zip(('dual_high','spy_high_gap_nonhigh'), groups):
        # Retain the earliest available window, then lock out the next h−1 starts.
        picks = []
        for i in np.flatnonzero(sel):
            if picks and i-picks[-1] < h:
                continue
            picks.append(i)
            out['events'].append(dict(base, group=label, signal_date=start.signal_date.iloc[i],
                                      entry_date=start.entry_date.iloc[i], end_date=frame.end_date.iloc[i+h-1],
                                      **dict(zip(METRICS,y[i]))))
        out['conditional'].append(dict(base, group=label, **dates(start,sel), n_nonoverlap=len(picks),
                                       **mean(y,sel)))
    out['conditional'].append(dict(base, group='dual_minus_spy_high_gap_nonhigh',
                                   n=sum(int(m.sum()) for m in groups), **bootstrap(y,groups,h)))


def portfolio(frame, context, out):
    is_sp = frame.spy_state.values == 'high'
    is_gap = frame.gap_state.values == 'high'
    both = is_sp & is_gap
    signal = dates(frame, both)
    starts = runs(both)
    ends = np.flatnonzero(both & ~np.r_[both[1:],False])
    for i,j in zip(starts, ends, strict=True):
        out['runs'].append(dict(context, first_signal=frame.signal_date.iloc[i],
                                last_signal=frame.signal_date.iloc[j], entry_date=frame.entry_date.iloc[i],
                                end_date=frame.end_date.iloc[j], months=j-i+1))
    monthly = frame.copy()
    for col,value in context.items():
        monthly[col] = value
    allocations = dict(dual=both, spy_only=is_sp, gap_only=is_gap, buy_hold=np.zeros(len(frame)),
                       static_dual=np.full(len(frame), both.mean()))
    for strategy, scale in allocations.items():
        weights = np.column_stack([1-.5*scale, np.zeros(len(frame)), .5*scale])
        net, traded, cagr, mdd = simulate(frame[ASSETS].values, weights)
        monthly[strategy+'_net'] = net
        monthly[strategy+'_traded'] = traded
        monthly[strategy+'_spy_w'] = weights[:,0]
        out['strategies'].append(dict(context, strategy=strategy, months=len(frame),
                                      start=frame.entry_date.iloc[0], end=frame.end_date.iloc[-1],
                                      dual_months=signal['n'], dual_runs=signal['n_runs'],
                                      dual_first=signal['first_signal'], dual_last=signal['last_signal'],
                                      avg_spy=weights[:,0].mean(), cagr=cagr, mdd=mdd,
                                      traded_per_year=traded.mean()*12))
    out['monthly'].append(monthly)


def main():
    for file, digest in HASH.items():
        assert hashlib.sha256((HERE.parent/file).read_bytes()).hexdigest()==digest, file
    out = {key:[] for key in ('grid','events','conditional','runs','strategies','monthly')}
    for scenario, window, threshold in SCENARIOS:
        data = panel(window, threshold)
        for period, frame in [('all',data),('pre2017',data[data.index<SPLIT]),('from2017',data[data.index>=SPLIT])]:
            context = dict(scenario=scenario,period=period)
            portfolio(frame, context, out)
            for h in (12,36):
                forecast(frame, context, h, out)
    for name, rows in out.items():
        table = pd.concat(rows) if name == 'monthly' else pd.DataFrame(rows)
        for key in ('n_runs','n_nonoverlap','valid_boot'):
            if key in table:
                table[key] = table[key].astype('Int64')
        table.to_csv(HERE/(name+'.csv'), index=False, float_format='%.10f')


if __name__ == '__main__':
    main()
