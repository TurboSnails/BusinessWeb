"""L-167. Scheduled order timing and two alternating long-only T+1 sleeves."""
import gzip
import hashlib
import json
import math
from pathlib import Path
import numpy as np
import pandas as pd
from scipy.optimize import brentq

HERE=Path(__file__).resolve().parent
QUOTES=HERE.parent/'etf-adjust-audit-2026-11-30'/'inputs-raw.json.gz'
CODES=['510300','510500','512100','159915','159901']


def prices(raw,code):
    dates=pd.DatetimeIndex([x[0] for x in raw['kline']['510300_fqt0'] if x[0]>='2017'])
    q=pd.DataFrame(raw['kline'][code+'_fqt0'],columns=['date','op','cl','hi','lo'])
    q.index=pd.to_datetime(q.pop('date'))
    q=q.loc['2016-12':].copy()
    assert q.index.is_unique and q.index.is_monotonic_increasing
    # A held unit gets split shares on the next quotation, cash at ex-date marked at par.
    q['units']=1.
    q['cash']=0.
    for x in raw['fhsp'][code]['splits']:
        if x['date']<'2017':
            continue
        i=q.index.searchsorted(pd.Timestamp(x['date']),side='right')
        a,b=map(float,x['ratio'].split(':'))
        q.loc[q.index[i],'units']*=b/a
    for x in raw['fhsp'][code]['dividends']:
        if x['ex']>='2017':
            assert pd.Timestamp(x['ex']) in q.index
            q.loc[x['ex'],'cash']+=x['per10']/10
    ref=q.cl.shift()/q.units-q.cash
    q['buygap']=q.op/ref-1
    q['sellgap']=q.cl/ref-1
    # Gross wealth marked immediately before/after trading. Cash dividends reinvested at open.
    q['overnight']=(q.op+q.cash)*q.units/q.cl.shift()
    q['intraday']=q.cl/q.op
    assert q.loc['2017':,'sellgap'].abs().max()<.215
    return q.reindex(dates)


def assess(x,dates):
    """Ratio of sums with missing days retained on the HAC grid."""
    ok=np.isfinite(x)
    avg=np.mean(x[ok])
    r=np.where(ok,x-avg,0)
    var=r@r+2*sum((1-k/11)*(r[k:]@r[:-k]) for k in range(1,11))
    t=avg*ok.sum()/np.sqrt(var)
    early=dates.year<2022
    best=pd.Series(x,index=dates).groupby(dates.year).sum().idxmax()
    return dict(n=int(ok.sum()),mean=avg,t=t,p=math.erfc(t/np.sqrt(2))/2,
                early=np.nanmean(x[early]),late=np.nanmean(x[~early]),best=int(best),
                ex_best=np.nanmean(x[dates.year!=best]))


def schedule(q):
    both=q.op.notna() & q.cl.shift().notna()
    delta=(1-q.overnight).where(both)
    clean=(q.buygap.abs()<.095) & (q.sellgap.shift().abs()<.095)
    cost=delta.where(clean)-.0003
    a=delta.where(clean).dropna()
    return dict(all=delta.mean(),pairs=int(both.sum()),mean=a.mean(),median=a.median(),
                higher_open=(a<0).mean(),flat=(a==0).mean(),q01=a.quantile(.01),q99=a.quantile(.99),
                test=assess(cost.to_numpy(),q.index))


def bookings(q):
    # Day flags and cumulative log price for one unit marked at open and close.
    gap=q.buygap.to_numpy()
    sell=q.sellgap.to_numpy()
    gross=(q.overnight*q.intraday).fillna(1.).to_numpy()
    close=np.cumprod(gross)
    op=close/q.intraday.to_numpy()
    start=next(i for i,g in enumerate(gap) if g<.095)
    assert sell[-1]>-.095 and start==0
    state=[]
    for leg in [0,1]:
        order=np.zeros(len(q),int)
        index=-1
        for i in range(leg,len(q)):
            if index<0 and i%2==leg and i<len(q)-1 and gap[i]<.095:
                order[i]=1
                index=i
            if index>=0 and i>index and sell[i]>-.095:
                order[i]=-1
                index=-1
        assert index==-1
        state.append(order)
    ref=np.zeros(len(q),int)
    ref[start],ref[-1]=1,-1
    return op,close,np.stack([*state,ref])


def account(book,fee):
    op,close,order=book
    # For existing positions count overnight and intraday returns, for entries intraday only.
    held=np.cumsum(order,axis=1)-order
    assert np.isin(held,[0,1]).all()
    gross=close/np.r_[1,close[:-1]]
    factors=np.where(held==1,gross,1.)
    factors=np.where(order==1,close/op/(1+fee),factors)
    factors[order==-1]*=(1-fee)
    nav=np.cumprod(factors,axis=1)
    return np.vstack([nav[:2].mean(axis=0),nav[-1]])


def perf(nav,years):
    full=np.column_stack([np.ones(2),nav])
    return dict(cagr=list(nav[:,-1]**(1/years)-1),
                drawdown=list((full/np.maximum.accumulate(full,axis=1)-1).min(axis=1)))


def run(q):
    book=bookings(q)
    years=(q.index[-1]-q.index[0]).days/365.25
    scenarios={str(b):perf(account(book,b/1e4),years) for b in [0,3,10,20]}
    def spread(fee):
        x=account(book,fee)
        return x[0,-1]-x[1,-1]
    root=brentq(spread,-.01,.01)*1e4
    nav=account(book,.001)
    delta=np.diff(np.r_[0.,np.log(nav[0]/nav[1])])
    return dict(schedule=schedule(q),rolling=dict(test=assess(delta,q.index),fees=scenarios,
                break_even_bp=root,entries=(book[-1][:2]==1).sum(axis=1).tolist())),nav


def main():
    raw=json.loads(gzip.decompress(QUOTES.read_bytes()))
    table={}
    paths={}
    for code in CODES:
        q=prices(raw,code)
        res,nav=run(q)
        table[code]=res
        paths[code+'_roll'],paths[code+'_hold']=nav
    tests=[a[k]['test'] for a in table.values() for k in ['schedule','rolling']]
    high=0.
    for j,t in enumerate(sorted(tests,key=lambda t:t['p'])):
        high=max(high,min(1,(len(tests)-j)*t['p']))
        t['holm']=high
        t['watch']=bool(t['t']>=3 and high<=.05 and min(t['early'],t['late'],t['ex_best'])>0)
    for code,a in table.items():
        b=a['rolling']
        dd=b['fees']['10']['drawdown']
        stress=b['fees']['20']['cagr']
        b['test']['watch'] &= bool(dd[0]>=dd[1]-.03 and stress[0]>stress[1])
        x=a['schedule']
        print(code,'timing',*[round(v*1e4,2) for v in [x['mean'],x['all'],x['q01'],x['q99']]],
              't',round(x['test']['t'],2),'roll',*[round(v*100,2) for v in b['fees']['10']['cagr']],
              'bp',round(b['break_even_bp'],2))
    out=dict(data_sha256=hashlib.sha256(QUOTES.read_bytes()).hexdigest(),funds=table)
    (HERE/'results.json').write_text(json.dumps(out,indent=2,allow_nan=False)+'\n')
    pd.DataFrame(paths,index=q.index).to_csv(HERE/'nav.csv',float_format='%.10f')


if __name__=='__main__':
    main()
