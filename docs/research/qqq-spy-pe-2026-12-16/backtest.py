"""Offline, fixed-design study. Python 3.12, numpy 2.5.5, pandas 2.3.3."""
from pathlib import Path
import numpy as np
import pandas as pd

HERE = Path(__file__).resolve().parent
ASSETS = ['spy', 'qqq', 'bill']
SPLIT = pd.Period('2017-01', freq='M')
SEED = 20261216
REPS = 10000
COST = 0.001


def read_monthly(file):
    data = pd.read_csv(HERE / file)
    data.index = pd.to_datetime(data.date).dt.to_period('M')
    assert data.index.equals(pd.period_range(data.index[0], data.index[-1], freq='M'))
    return data


def signals():
    pe = read_monthly('pe.csv')
    assert (pe[['qqq', 'spy']] > 0).all().all()
    pe['gap'] = (pe.qqq - pe.spy).round(8)
    pe['ratio'] = (pe.qqq / pe.spy).round(12)
    for key in ('gap', 'ratio', 'spy', 'gap60'):
        src = pe['gap' if key == 'gap60' else key]
        window = 60 if key == 'gap60' else 120
        pct = src.rolling(window + 1, min_periods=61).apply(
            lambda a: (a[:-1] <= a[-1]).mean(), raw=True)
        pe[key+'_pct'] = pct
        pe[key+'_state'] = np.select(
            [pct >= .80, pct <= .20, pct.isna()], ['high', 'low', ''], 'normal')
    return pe


def align(pe):
    prices = read_monthly('prices.csv')
    assert prices.index.equals(pd.period_range('2006-11', '2026-11', freq='M'))
    ret = prices[['spy_adj', 'qqq_adj']].pct_change(fill_method=None).iloc[1:]
    ret.columns = ASSETS[:2]
    ret['bill'] = prices.ff_rf
    assert ret.bill.isna().sum() == 1 and pd.isna(ret.bill.iloc[-1])
    ret.loc[ret.index[-1], 'bill'] = prices.bil_adj.iloc[-1]/prices.bil_adj.iloc[-2]-1
    ret['entry_date'] = prices.date.shift()
    ret['end_date'] = prices.date
    assert ret.notna().all().all()
    # A return ending in t starts at the close in t−1 and uses the PE label in t−2.
    lag = pe.reindex(ret.index - 2).rename(columns={'date':'signal_date','spy':'sp_pe','qqq':'ndx_pe'})
    lag.index = ret.index
    assert lag.notna().all().all()
    return pd.concat([lag, ret], axis=1)


def block_draws(n, h):
    rng = np.random.default_rng(SEED)
    starts = rng.integers(n, size=(REPS, (n+h-1)//h, 1))
    return ((starts + np.arange(h)) % n).reshape(REPS, -1)[:, :n]


def compare(y, high, indices):
    b = high[indices]
    k = b.sum(axis=1)
    ok = (k > 0) & (k < len(y))
    if not ok.any():
        return np.full(3, np.nan), np.full(3, np.nan), 0
    total = y[indices].sum(axis=1)[ok]
    hot = (y*high[:, None])[indices].sum(axis=1)[ok]
    n = k[ok, None]
    diffs = hot/n - (total-hot)/(len(y)-n)
    lo, hi = np.quantile(diffs, [.025, .975], axis=0)
    return lo, hi, int(ok.sum())


def forecasts(panel, period, h):
    # A segment never borrows a forward return from the next one.
    levels = np.vstack([np.ones(2), (1+panel[['spy','qqq']]).cumprod().values])
    f = (levels[h:]/levels[:-h])**(12/h) - 1
    y = np.column_stack([f[:,0], f[:,0] < 0, f[:,1]-f[:,0]])
    cols = ['spy_ann', 'spy_loss_freq', 'qqq_minus_spy_ann']
    indices = block_draws(len(y), h)
    for key in ('gap', 'ratio', 'spy', 'gap60'):
        state = panel[key+'_state'].values[:len(y)]
        high = state == 'high'
        base = dict(period=period, horizon=h, signal=key,
                    first_signal=panel.signal_date.iloc[0], last_signal=panel.signal_date.iloc[len(y)-1],
                    n_high_runs=int((high & ~np.r_[False,high[:-1]]).sum()))
        for g in ('high', 'normal', 'low', 'nonhigh'):
            sel = ~high if g == 'nonhigh' else state == g
            mean = y[sel].mean(axis=0) if sel.any() else [np.nan]*3
            yield dict(base, group=g, n=sel.sum(), **dict(zip(cols, mean)))
        lo, hi, valid = compare(y, high, indices)
        delta = y[high].mean(axis=0)-y[~high].mean(axis=0) if valid else [np.nan]*3
        row = dict(base, group='high_minus_nonhigh', n=len(y), valid_boot=valid, **dict(zip(cols, delta)))
        for i, col in enumerate(cols):
            row[col+'_lo'], row[col+'_hi'] = lo[i], hi[i]
        yield row


def strategies(states):
    n = len(states)
    high, low = states == 'high', states == 'low'
    q = np.where(high, 0., np.where(low, 1., .5))
    z = np.zeros(n)
    timing = np.column_stack([1-.5*high, z, .5*high])
    rotation = np.column_stack([1-q, q, z])
    return dict(spy_hold=np.tile([1., 0., 0.], (n, 1)),
                balanced=np.tile([.5, .5, 0.], (n, 1)),
                timing=timing, static_timing=np.tile(timing.mean(axis=0), (n, 1)),
                rotation=rotation, static_rotation=np.tile(rotation.mean(axis=0), (n, 1)))


def simulate(returns, weights):
    gross = weights*(1+returns)
    factors = gross.sum(axis=1)
    # Mark to market before each rebalance. Include opening buys, no terminal sales.
    before = np.vstack([np.zeros(3), (gross/factors[:, None])[:-1]])
    traded = np.abs(weights-before).sum(axis=1)
    net = factors*(1-traded*COST)
    value = np.r_[1., net.cumprod()]
    mdd = (value/np.maximum.accumulate(value)-1).min()
    return net-1, traded, value[-1]**(12/len(net))-1, mdd


def results(panel, period):
    for key in ('gap', 'ratio', 'spy', 'gap60'):
        high = panel[key+'_state'].values == 'high'
        for label, weights in strategies(panel[key+'_state'].values).items():
            ret, turn, cagr, mdd = simulate(panel[ASSETS].values, weights)
            if period == 'all' and key == 'gap':
                panel[label+'_net'] = ret
                panel[label+'_traded'] = turn
                if label in ('timing', 'rotation'):
                    panel[label+'_spy_w'] = weights[:,0]
            yield dict(period=period, signal=key, strategy=label, months=len(ret),
                       start=panel.entry_date.iloc[0], end=panel.end_date.iloc[-1],
                       n_high=high.sum(), n_high_runs=(high & ~np.r_[False,high[:-1]]).sum(),
                       avg_spy=weights[:,0].mean(), avg_qqq=weights[:,1].mean(),
                       cagr=cagr, mdd=mdd, traded_per_year=turn.sum()*12/len(ret))


def save(data, name):
    pd.DataFrame(data).to_csv(HERE / name, float_format='%.10f', index=False)


def main():
    pe = signals()
    panel = align(pe)
    assert (panel.gap_state != '').all()
    portfolio, forward = [], []
    for period, frame in [('all',panel), ('pre2017',panel.loc[panel.index<SPLIT]),
                          ('from2017',panel.loc[panel.index>=SPLIT])]:
        portfolio.extend(results(frame,period))
        for h in (12,36):
            forward.extend(forecasts(frame,period,h))
    for h in (12,36):
        for asset in ('spy','qqq'):
            panel[f'{asset}_fwd_{h}m_ann'] = ((1+panel[asset]).rolling(h).apply(
                np.prod, raw=True).shift(1-h))**(12/h)-1
    save(pe,'signals.csv')
    save(panel,'monthly.csv')
    save(portfolio,'strategies.csv')
    save(forward,'forward.csv')


if __name__ == '__main__':
    main()
