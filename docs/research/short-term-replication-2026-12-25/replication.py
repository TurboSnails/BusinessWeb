"""L-176. Calendar and trigger translation. No individual-stock input beyond L-174."""
from pathlib import Path
from zoneinfo import ZoneInfo
from datetime import datetime
import gzip
import json
import hashlib
import sys

import pandas as pd
import numpy as np

HERE=Path(__file__).resolve().parent
OLD=HERE.parent/'short-term-shock-etf-2026-12-25'
sys.path.insert(0,str(OLD))
from shock import account, inference, matched, trade, RAW, SIGNALS, FEE, BASE, prices
from expiry_l169 import Bar

US=HERE.parent/'qqq-spy-pe-2026-12-16'/'cross'/'inputs'
FUNDS=['QQQ','SPY','IWM']
SOURCES=[HERE/'PLAN.md',HERE/'replication.py',HERE/'indices.json.gz',RAW,SIGNALS,
         OLD/'shock.py',BASE/'expiry_l169.py']+[US/(k+'.json') for k in FUNDS]


def snapshot():
    return {p.name:hashlib.sha256(p.read_bytes()).hexdigest() for p in SOURCES}


def us_prices(code,days):
    raw=json.loads((US/(code+'.json')).read_text())['chart']['result'][0]
    assert raw['meta']['symbol']==code
    q=raw['indicators']['quote'][0]
    adj=raw['indicators']['adjclose'][0]['adjclose']
    dates=[datetime.fromtimestamp(t,ZoneInfo('America/New_York')).date().isoformat() for t in raw['timestamp']]
    assert days==[d for d in dates if days[0]<=d<=days[-1]]
    bars=[]
    for i,d in enumerate(dates):
        if d<days[0] or d>days[-1]:
            continue
        assert i>0 and adj[i-1]>0 and adj[i]>0
        o,c=q['open'][i],q['close'][i]
        assert 0<q['low'][i]<=min(o,c)<=max(o,c)<=q['high'][i]
        bars.append(Bar(o*adj[i]/c,adj[i],adj[i-1]))
    return bars


def us_trade(bars,i,fee):
    # Complete US quotes were checked before execution, no Chinese price limits.
    b=bars[i].op
    g=bars[i+5].op/b
    n=g*(1-fee)/(1+fee)
    return dict(filled=True,end=i+5,net=n-1,gross=g-1,
                marks=[z.cl/b/(1+fee) for z in bars[i:i+5]]+[n])


def buy_hold(days,bars,cn):
    # First signal-day open to the final scheduled liquidation open.
    begin=next(i for i,b in enumerate(bars) if b.op and (not cn or b.op<b.ref*1.095-1e-12))
    end=next(i for i in range(len(bars)-2,begin,-1)
             if bars[i].op and (not cn or bars[i].op>bars[i].ref*.905+1e-12))
    units=1/(bars[begin].op*(1+FEE))
    cash=0.
    marks=[1.,units*bars[begin].cl]
    for i in range(begin+1,end+1):
        b=bars[i]
        units*=b.split
        cash+=units*b.cash
        marks.append(cash+units*(b.op*(1-FEE) if i==end else b.cl))
    years=(pd.Timestamp(days[-2])-pd.Timestamp(days[0])).days/365.25
    return dict(begin=days[begin],end=days[end],nav=marks[-1],cagr=marks[-1]**(1/years)-1,
                drawdown=float((np.array(marks)/np.maximum.accumulate(marks)-1).min()))


def segment(g):
    hit=g[g.shock]
    assert len(g)>len(hit)
    return dict(n=len(hit),net=hit.net.mean(),diff=hit.net.mean()-g.loc[~g.shock,'gross'].mean())


def run_one(days,bars,flags,split,cn):
    assert list(flags.index)==days and len(bars)==len(days) and flags.notna().all()
    assert all(b.op and b.cl and min(b.op,b.cl,b.ref)>0 for b in bars)
    execute=trade if cn else us_trade
    rows=[]
    events=[]
    for i,d in enumerate(days[:-7]):
        b=bars[i]
        a=execute(bars,i+1,FEE)
        late=execute(bars,i+2,FEE)
        if flags.iloc[i]:
            events.append((i+1,a))
        rows.append(dict(date=d,shock=flags.iloc[i],change=(b.cl+b.cash)/(b.ref+b.cash)-1,
                         gross=a['gross'],net=a['net'],late=late['net'],late_gross=late['gross'],
                         double=execute(bars,i+1,2*FEE)['net'],filled=a['filled'],
                         exit=days[a['end']] if a['filled'] else None))
    f=pd.DataFrame(rows)
    hit=f[f.shock]
    other=f[~f.shock]
    assert len(hit)>0 and len(other)>0
    a=inference(f.net.to_numpy(),f.gross.to_numpy(),f.shock.to_numpy())
    a.update(start=days[0],last_signal=days[-8],end=days[-2],cut=split,n=len(hit),days=len(f),
             filled=int(hit.filled.sum()),gross=hit.gross.mean(),win=(hit.net>0).mean(),
             worst=hit.net.min(),best=hit.net.max(),median=hit.net.median(),
             before=segment(f[f.date<split]),after=segment(f[f.date>=split]),
             skip10=hit.net.sort_values().iloc[:-10].mean()-a['baseline'],
             late=hit.late.mean()-other.late_gross.mean(),double=hit.double.mean()-a['baseline'],
             matched=matched(f),account=account(days,events,len(days)-2),buy_hold=buy_hold(days,bars,cn),
             annual=hit.net.groupby(hit.date.str[:4]).agg(['size','mean']).to_dict('index'))
    return a,f


def screen(out):
    adj=0
    for i,k in enumerate(sorted(out,key=lambda k:out[k]['p'])):
        a=out[k]
        adj=min(1,max(adj,(len(out)-i)*a['p']))
        a['holm']=adj
        a['watch']=bool(a['n']>=100 and a['net']>0 and a['diff']>=.0025 and a['t']>=3 and adj<=.05
            and all(a[x]['n']>0 and a[x]['diff']>0 for x in ['before','after'])
            and min(a[x] for x in ['skip10','late','double'])>0 and a['matched']['coverage']>=.6
            and a['matched']['diff']>0 and a['account']['cagr']>0)


def clean(x):
    if isinstance(x,dict):
        return {k:clean(v) for k,v in x.items()}
    return None if isinstance(x,float) and not np.isfinite(x) else x


def main():
    idx=json.load(gzip.open(HERE/'indices.json.gz'))
    raw=json.load(gzip.open(RAW))
    flags=pd.read_csv(SIGNALS,index_col='date').shock
    levels=pd.Series(idx['CSI']).sort_index()
    # API interval start on a holiday can repeat the next trading day's close.
    for holiday in ['2018-01-01','2022-01-01']:
        if holiday in levels:
            assert holiday not in flags.index and levels[holiday]==levels.shift(-1)[holiday]
            levels=levels.drop(holiday)
    cn=levels.pct_change(fill_method=None).dropna()<=-.02+1e-10
    us=pd.Series(idx['RSP']).sort_index().pct_change(fill_method=None).dropna()<=-.02+1e-10
    ref=flags.loc['2014-01-01':]
    alt=cn.loc[ref.index]
    assert ref.index.equals(cn.loc[:ref.index[-1]].index)
    overlap=dict(days=len(ref),original=int(ref.sum()),proxy=int(alt.sum()),both=int((ref&alt).sum()),
                 recall=(ref&alt).sum()/ref.sum(),precision=(ref&alt).sum()/alt.sum())
    out={}
    frames=[]
    for period,codes in [('early',['159915','510300']),('recent',['159915','510300','510500']),('us',FUNDS)]:
        for code in codes:
            if period=='early':
                start=raw['kline'][code+'_fqt0'][1][0]
                signal=flags.loc[start:'2013-03-29']
                split=signal.index[(len(signal)-7)//2]
            elif period=='recent':
                signal=cn.loc['2023-08-24':'2026-11-27']
                split='2025-10-30'
            else:
                signal=us.loc['2003-05-01':'2026-11-27']
                split='2015-01-01'
            days=list(signal.index)
            if period=='us':
                bars=us_prices(code,days)
            else:
                assert days==[d for d,*_ in raw['kline'][code+'_fqt0'] if days[0]<=d<=days[-1]]
                bars=prices(raw,code,days)
            k=period+'_'+code
            out[k],frame=run_one(days,bars,signal,split,period!='us')
            frames.append(frame.assign(rule=k))
    screen(out)
    result=clean(dict(hashes=snapshot(),overlap=overlap,rules=out))
    print(overlap)
    for k,a in result['rules'].items():
        print(k,a['n'],a['net'],a['diff'],a['t'],a['holm'],a['account']['cagr'],a['watch'])
    (HERE/'results.json').write_text(json.dumps(result,indent=2,allow_nan=False)+'\n')
    pd.concat(frames).to_csv(HERE/'daily.csv.gz',index=False,compression=dict(method='gzip',mtime=0))


if __name__=='__main__':
    main()
