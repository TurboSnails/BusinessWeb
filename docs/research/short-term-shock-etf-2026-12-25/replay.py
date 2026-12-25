"""Post-hoc execution stress. No tuning, no new signal. Independent 159915 daily cash ledger."""
import gzip
import json
import pandas as pd
import numpy as np
from shock import HERE,RAW,SIGNALS,START,END


def replay(q,days,signals,fee=.0008,delay=1,exclude=()):
    cash=peak=1.
    units=dd=0.
    nav=[]
    trades=[]
    entry=None
    skipped=0
    last=0
    risk=0
    for i,d in enumerate(days):
        signal=days[i-delay] if i>=delay else None
        want=signal in signals and signal[:4] not in exclude
        op,cl=q.get(d,(None,None))
        normal=op is not None and d!='2021-02-09'
        if units:
            skipped+=int(want)
            if i>=entry+5 and normal and op>last*.905+1e-12:
                cash=units*op*(1-fee)
                trades.append([days[entry],d,cash/basis-1,cash])
                units=0.
        elif want and normal and op<last*1.095-1e-12:
            entry=i
            basis=cash
            units=cash/(op*(1+fee))
            cash=0.
        last=cl or last
        risk+=int(bool(units))
        value=cash+units*last
        peak=max(peak,value)
        dd=min(dd,value/peak-1)
        nav.append(value)
    assert not units
    duration=(pd.Timestamp(days[-1])-pd.Timestamp(days[0])).days/365.25
    r=np.array([x[2] for x in trades])
    values=pd.Series(nav,index=days)
    yr=values.groupby(values.index.str[:4]).last()
    annual=yr/yr.shift(1,fill_value=1)-1
    return dict(n=len(trades),skipped=skipped,nav=cash,cagr=cash**(1/duration)-1,drawdown=dd,
                exposure=risk/len(days),worst=r.min(),best=r.max(),years=annual.to_dict(),
                end_without_best10=np.prod(1+np.sort(r)[:-10])),trades


def run():
    raw=json.load(gzip.open(RAW))
    main={d:[o,c] for d,o,c,*_ in raw['kline']['159915_fqt0'] if '2013-01-01'<=d<='2023-09-28'}
    second=json.load(gzip.open(HERE/'tencent.json.gz'))['rows']
    assert main.keys()==second.keys()
    calendar=[d for d,*_ in raw['kline']['510300_fqt0'] if START<=d<='2023-09-28']
    flags=pd.read_csv(SIGNALS,index_col='date').shock.loc[START:END]
    signals=set(flags.index[flags])
    days=calendar[:len(flags)+6]
    result=json.loads((HERE/'results.json').read_text())['funds']['159915']['account']
    report=dict(days=len(main),open_diff=sum(main[d][0]!=second[d][0] for d in main),
                close_diff=sum(main[d][1]!=second[d][1] for d in main))
    for k,q,kw in [('base',main,{}),('tencent',second,{}),('late',main,dict(delay=2)),
                   ('double',main,dict(fee=.0016)),('skip2015',main,dict(exclude=['2015'])),
                   ('skip2015_2020',main,dict(exclude=['2015','2020']))]:
        a,trades=replay(q,days+([calendar[len(days)]] if k=='late' else []),signals,**kw)
        if k=='base':
            assert [t[:2] for t in trades]==[t[:2] for t in result['closed']]
            np.testing.assert_allclose([t[2:] for t in trades],[t[2:] for t in result['closed']],atol=1e-12,rtol=0)
            for j in ['cagr','drawdown','nav','n','skipped']:
                assert abs(a[j]-result[j])<1e-12
        if k=='tencent':
            report['different_trades']=sum(t[:2]!=v[:2] or abs(t[2]-v[2])>1e-12
                                           for t,v in zip(trades,result['closed'],strict=True))
        report[k]=a
        print(k,a['n'],a['cagr'],a['drawdown'],a['end_without_best10'])
    (HERE/'audit.json').write_text(json.dumps(report,indent=2,allow_nan=False)+'\n')


if __name__=='__main__':
    run()
