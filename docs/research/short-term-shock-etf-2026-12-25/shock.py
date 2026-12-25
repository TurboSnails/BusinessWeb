"""L-175. Implements frozen ETF test and a separately funded non-overlap account."""
import sys
from pathlib import Path
import json
import gzip
import hashlib
import numpy as np
import pandas as pd

HERE=Path(__file__).resolve().parent
BASE=HERE.parent/'short-term-expiry-2026-12-25'
SIGNALS=HERE.parent/'short-term-pressure-2026-12-25'/'market.csv'
sys.path.insert(0,str(BASE))
from expiry_l169 import RAW, prices

FUNDS=['510300','510500','159915']
FEE=.0008
START,END='2013-04-01','2023-08-15'
SOURCES=[HERE/'PLAN.md',HERE/'shock.py',BASE/'expiry_l169.py',RAW,SIGNALS]


def digest():
    return hashlib.sha256(b''.join(p.read_bytes() for p in SOURCES)).hexdigest()


def trade(bars,i,fee=FEE):
    b=bars[i]
    if not b.op or b.op>=b.ref*1.095-1e-12:
        return dict(filled=False,end=i,net=0.,gross=0.,marks=[])
    cost=b.op*(1+fee)
    marks=[b.cl/cost]
    units,cash=1.,0.
    for j in range(i+1,len(bars)):
        z=bars[j]
        units*=z.split
        cash+=units*z.cash
        if j>=i+5 and z.op and z.op>z.ref*.905+1e-12:
            value=z.op*units
            net=(value*(1-fee)+cash)/cost-1
            return dict(filled=True,end=j,net=net,gross=(value+cash)/b.op-1,marks=marks+[1+net])
        marks.append((units*(z.cl or z.ref)+cash)/cost)
    raise ValueError('truncated trade')


def account(days,events,last):
    occupied=-1
    nav=peak=1.
    dd=0.
    closed=[]
    skip=0
    for i,t in events:
        if i<=occupied:
            skip+=1
            continue
        if not t['filled']:
            continue
        occupied=t['end']
        for mark in t['marks']:
            peak=max(peak,nav*mark)
            dd=min(dd,nav*mark/peak-1)
        nav*=1+t['net']
        closed.append([days[i],days[occupied],t['net'],nav])
    years=(pd.Timestamp(days[max(last,occupied)])-pd.Timestamp(days[0])).days/365.25
    return dict(n=len(closed),skipped=skip,nav=nav,drawdown=dd,cagr=nav**(1/years)-1,closed=closed)


def inference(net,gross,shock):
    n=len(net)
    a,b=net[shock].mean(),gross[~shock].mean()
    p=shock.mean()
    u=np.where(shock,(net-a)/p,-(gross-b)/(1-p))
    var=u@u+2*sum((1-lag/26)*(u[lag:]@u[:-lag]) for lag in range(1,26))
    se=np.sqrt(var)/n
    rng=np.random.default_rng(20261225)
    k=(n+25)//26
    start=rng.integers(n,size=(9999,k))
    stop=start+np.r_[np.full(k-1,26),n-26*(k-1)]
    def sums(values):
        cs=np.r_[0,np.cumsum(np.r_[values,values[:26]])]
        return (cs[stop]-cs[start]).sum(axis=1)
    cnt=sums(shock.astype(int))
    ok=(cnt>0)&(cnt<n)
    sim=sums((net-a)*shock)[ok]/cnt[ok]-sums((gross-b)*(~shock))[ok]/(n-cnt[ok])
    return dict(net=a,baseline=b,diff=a-b,se=se,t=(a-b)/se,p=float((1+sum(sim>=a-b))/(1+len(sim))))


def matched(f):
    buckets=np.floor(f.change*200+1e-10)
    control=f[~f.shock].groupby(buckets).gross.agg(['size','mean'])
    ref=buckets[f.shock].map(control['mean'].where(control['size']>=5))
    diff=(f.loc[f.shock,'net']-ref).dropna()
    return dict(n=len(diff),coverage=len(diff)/len(ref),diff=diff.mean() if len(diff) else None)


def analyze(code,raw,days,flags):
    bars=prices(raw,code,days)
    if code=='159915':
        bars[days.index('2021-02-09')].op=None
    assert days[:len(flags)]==list(flags.index)
    rows=[]
    events=[]
    for i,(d,flag) in enumerate(flags.items()):
        base=trade(bars,i+1)
        late=trade(bars,i+2)
        b=bars[i]
        change=(b.cl+b.cash)/(b.ref+b.cash)-1 if b.cl else np.nan
        rows.append(dict(date=d,shock=flag,net=base['net'],gross=base['gross'],filled=base['filled'],
                         exit=days[base['end']] if base['filled'] else None,change=change,
                         late=late['net'],late_gross=late['gross'],double=trade(bars,i+1,2*FEE)['net']))
        if flag:
            events.append((i+1,base))
    f=pd.DataFrame(rows)
    pos=f[f.shock]
    neg=f[~f.shock]
    stats=inference(*(f[k].to_numpy() for k in ['net','gross','shock']))
    stats.update(n=len(pos),no_buy=int((~pos.filled).sum()),win=float((pos.net>0).mean()),
                 gross=pos.gross.mean(),median=pos.net.median(),worst=pos.net.min(),
                 best=pos.net.max(),skip10=pos.net.sort_values().iloc[:-10].mean()-neg.gross.mean(),
                 double=pos.double.mean()-neg.gross.mean(),late=pos.late.mean()-neg.late_gross.mean(),
                 matched=matched(f),account=account(days,events,len(flags)+5),
                 annual=pos.net.groupby(pos.date.str[:4]).agg(['size','mean']).to_dict('index'))
    for k,mask in [('early',f.date<'2019'),('recent',f.date>='2019')]:
        stats[k]=f.loc[mask&f.shock,'net'].mean()-f.loc[mask&~f.shock,'gross'].mean()
    return stats,f.assign(code=code)


def run():
    raw=json.load(gzip.open(RAW))
    days=[r[0] for r in raw['kline']['510300_fqt0'] if START<=r[0]<='2023-09-28']
    flags=pd.read_csv(SIGNALS,index_col='date').shock.loc[START:END]
    summaries={}
    daily=[]
    for code in FUNDS:
        summaries[code],frame=analyze(code,raw,days,flags)
        daily.append(frame)
    adj=0
    for i,k in enumerate(sorted(summaries,key=lambda j:summaries[j]['p'])):
        a=summaries[k]
        adj=min(1,max(adj,(len(FUNDS)-i)*a['p']))
        a['holm']=adj
        a['watch']=bool(a['n']>=100 and a['net']>0 and a['diff']>=.0025 and a['t']>=3 and adj<=.05
           and min(a[j] for j in ('early','recent','skip10','late','double'))>0
           and a['matched']['coverage']>=.6 and a['matched']['diff']>0 and a['account']['cagr']>0)
        print(k,{j:v for j,v in a.items() if j not in ['account','annual']},
              {j:v for j,v in a['account'].items() if j!='closed'})
    out=dict(source=digest(),days=len(flags),funds=summaries)
    (HERE/'results.json').write_text(json.dumps(out,indent=2,allow_nan=False)+'\n')
    pd.concat(daily).to_csv(HERE/'daily.csv.gz',index=False,compression=dict(method='gzip',mtime=0))


if __name__=='__main__':
    run()
