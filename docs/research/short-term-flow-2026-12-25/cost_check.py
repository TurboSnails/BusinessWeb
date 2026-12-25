"""Post-hoc stress tests for the frozen rankings, without optimizing fees or thresholds."""
import json
import numpy as np
import pandas as pd
from panel import HERE, load, factors
from rotation import KEYS, scores, target_weights, simulate, inference
from outside import load_outside


def expanded():
    c,s,use,source = load_outside()
    ok,f,r,v,streak = factors(dict(close=c,shares=s,size=c*s))
    change = c.ffill().pct_change(fill_method=None)
    safe = (s/s.shift()).ge(2/3) & (s/s.shift()).le(1.5) & change.abs().le(.23)
    ok &= use & safe.rolling(20).min().eq(1) & c.notna().rolling(6).min().eq(1)
    start = ok.index.searchsorted('2020-01-14')
    # Outside diagnostic starts on the first date with >=12 funds. On thin dates use cash.
    live = ok.sum(axis=1)>=12
    eligible = ok.loc[live & (ok.index>=ok.index[start]) & (ok.index<=ok.index[-8])]
    old = json.loads((HERE/'outside.json').read_text())
    assert eligible.any().sum()==old['codes'] and len(eligible)==old['signals']
    pool = ok.div(ok.sum(axis=1).clip(lower=1),axis=0)
    a = scores(*(x.where(ok) for x in (f,r,v,streak)))
    adj = (1+change.where(change.abs()<=.23,0.)).cumprod()
    future = (adj.shift(-7)/adj.shift(-2)-1).where(c.shift(-2).notna(),0.)
    avg = future.where(ok).mean(axis=1)
    assert np.isclose(avg.loc[eligible.index].mean(),old['pool'])
    targets = [pool]
    for k in KEYS[1:]:
        selected = a[k].rank(axis=1,method='first',ascending=False) <= 4
        edge = (future.where(selected).mean(axis=1)-avg).loc[eligible.index]
        assert np.isclose(edge.mean(),old['stats'][k]['edge'])
        targets.append(selected/4)
    # Remove pre-trading rows. Skip rebalancing on a thin signal day by holding cash instead.
    index = ok.index[start:]
    valid = live.loc[index].to_numpy()
    targets = np.stack([t.loc[index].to_numpy() for t in targets],axis=1)
    targets[~valid] = 0.
    gap = change.where(c.notna()).loc[index].to_numpy()
    # Extremes and price outages are not fills. The reported raw series does not include dividends.
    gap[abs(gap)>.23] = np.nan
    return adj.loc[index].to_numpy(),gap,targets,index,source,c.loc[index]


def run_accounts(px, gap, targets, dates, fee, delay=2, strict=False):
    # Independent implementation. Each sleeve keeps cash and adjusted fund units.
    n = len(dates)
    out = {}
    for k,name in enumerate(KEYS):
        series = np.ones((n,5))
        traded=np.zeros(n)
        freezes, end_value = 0,0.
        for i in range(5):
            units = np.zeros(px.shape[1])
            cash = 1.
            for j in range(delay+i,n,5):
                if j>n-6:
                    break
                mark = px[j]
                current = units*mark
                equity = cash + current.sum()
                goal = equity*targets[j-delay,k]
                sell = np.maximum(current-goal,0.)
                buy = np.maximum(goal-current,0.)
                good = np.isfinite(gap[j])
                cap = .095
                sells = good & (gap[j]>-cap)
                buys = good & (gap[j]<cap)
                freezes += np.count_nonzero((~sells & (sell>1e-8))|(~buys & (buy>1e-8)))
                sell[~sells] = 0.
                buy[~buys] = 0.
                cash += sell.sum()*(1-fee)
                if cash<buy.sum()*(1+fee):
                    buy *= cash/(buy.sum()*(1+fee))
                traded[j] += sell.sum()+buy.sum()
                cash -= buy.sum()*(1+fee)
                units = (current-sell+buy)/mark
                assert cash>=-1e-10 and units.min()>=-1e-10
                end = j+5 if j+5<=n-6 else n-1
                series[j:end+1,i] = cash+(px[j:end+1]*units).sum(axis=1)
            value = units*px[-1]
            tradable = gap[-1]>-.095
            end_value += value[~tradable].sum()/5
            traded[-1] += value[tradable].sum()
            series[-1,i] = cash+value[tradable].sum()*(1-fee)+(0 if strict else value[~tradable].sum())
        turnover = np.sum(traded/(series.sum(axis=1)+traded*fee))
        nav = series.mean(axis=1)
        out[name]=dict(nav=nav,turnover=turnover,freezes=int(freezes),end_stuck=end_value)
    return out


def summarize(results,dates):
    out = {}
    days = pd.to_datetime(dates)
    years = (days[-1]-days[0]).days/365.25
    base = results['equal']['nav']
    for key,row in results.items():
        x = row['nav']
        excess = np.diff(np.log(x/base))
        late = days.searchsorted('2023')
        out[key] = dict(cagr=x[-1]**(1/years)-1, maxdd=np.min(x/np.maximum.accumulate(x)-1),
                        turnover=row['turnover']/years, blocked=row['freezes'], terminal_stuck=row['end_stuck'],
                        from_2023=(x[-1]/x[late-1])**(365.25/(days[-1]-days[late-1]).days)-1,
                        before_2023=x[late-1]**(365.25/(days[late-1]-days[0]).days)-1,
                        excess=inference(excess) if key!='equal' else None)
    return out


def audit_main():
    p=load()
    w=target_weights(p)
    orig = simulate(p,w)
    ref, _, turns, blocked = orig
    mark=p['open'].fillna(p['close'].ffill()).loc['2020':].fillna(1.).to_numpy()
    days=p['open'].loc['2020':].index
    start = len(w)-len(days)
    gap=p['gap'].loc['2020':].to_numpy()
    accounts=run_accounts(mark,gap,w[start:],days,.001)
    checks={}
    for i,k in enumerate(KEYS):
        err=np.max(np.abs(accounts[k]['nav']-ref[k].to_numpy()))
        assert err<1e-10 and accounts[k]['freezes']==blocked[i]
        assert abs(accounts[k]["turnover"]-turns[i])<1e-8
        checks[k]=float(err)
    stress = summarize(accounts,days)
    return dict(differences=checks,summary=stress)


if __name__=='__main__':
    out={'primary':audit_main()}
    print('Matched all primary NAVs',flush=True)
    px,gap,w,days,src,raw=expanded()
    out['outside']={}
    for name,fee,delay in [('base',.001,2),('free',0.,2),('double',.002,2),('late',.001,3)]:
        accounts=run_accounts(px,gap,w,days,fee,delay)
        out['outside'][name]=summarize(accounts,days)
    (HERE/'cost_check.json').write_text(json.dumps(out,indent=2,allow_nan=False,default=lambda x:x.item())+'\n')
