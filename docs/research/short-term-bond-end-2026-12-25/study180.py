"""L-180. Fixed end-of-month Treasury fund study. No network dependencies."""
import json
import hashlib
from datetime import date
from functools import lru_cache
import numpy as np
import pandas as pd
from capture import HERE,DATA,MARKET,INDEX,load

START={'XNYS':'2002-08','XLON':'2008-01','XMIL':'2008-01','511010':'2013-04','511260':'2017-09'}
CAL=load('calendar')['days']
DIV=load('cash')
FEE={k:.0005 if m=='XNYS' else .0008 for k,m in MARKET.items()}

def tape(k):
    m=MARKET[k]
    data=load(k)
    assert not data['events'].get('splits')
    quotes=data['rows']
    days=[d for d in CAL[m] if d>=min(quotes)]
    assert set(d for d,v in quotes.items() if v[4] and v[4]>0)<=set(days)
    ref=load(INDEX[m])['rows']
    calendar=set(days)
    assert not [d for d,v in ref.items() if d>=days[0] and v[1] and d not in calendar]
    div=DIV[k]['div']
    assert not [d for d in div if d>=days[0] and d not in days]
    a=pd.DataFrame.from_dict(quotes,orient='index',columns=['op','cl','hi','lo','volume','adj']).reindex(days)
    a['cash']=[div.get(d,0.) for d in days]
    for field in ('op','cl'):
        a['ok_'+field]=(a.volume>0)&(a.op>0)&(a.cl>0)&a[field].between(a.lo,a.hi)
    a['mark']=a.cl.where(a.ok_cl).ffill()
    return a,dict(calendar=len(days),start=days[0],last=days[-1],missing_reference=[d for d in days if not ref.get(d,[0,0])[1]],
                  outside=int(((a.cl>0)&~a.cl.between(a.lo,a.hi)).sum()),bad_cl=int((~a.ok_cl).sum()),
                  bad_op=int((~a.ok_op).sum()),cash=int((a.cash>0).sum()))

def windows(days,k):
    loc={d:i for i,d in enumerate(days)}
    start=START.get(k,START.get(MARKET[k]))
    for t,d in enumerate(days[:-1]):
        month=d[:7]
        if not (start<=month<='2026-10') or month==days[t+1][:7]:
            continue
        left=next(i for i in range(max(0,t-24),t+1) if days[i][:7]==month)
        plan=days[left:t+1]
        if MARKET[k]=='XNYS' and month=='2012-10':
            plan=sorted(plan+['2012-10-29','2012-10-30'])
        def pair(offset):
            j=len(plan)-1-offset
            if j<2 or (j==2 and not left):
                return None
            return (loc[plan[j-3]] if j>=3 else left-1,loc[plan[j]])
        main=pair(0)
        ctrl=[pair(i) for i in (5,10,15) if pair(i)]
        same=[pair(i) for i in range(3,len(plan)) if pair(i) and
              date.fromisoformat(plan[-1-i]).weekday()==date.fromisoformat(d).weekday()]
        assert main and ctrl
        yield month,main,ctrl,same

def trade(q,start,end,fee,opening=False):
    key,ok=('op','ok_op') if opening else ('cl','ok_cl')
    i=start+int(opening)
    j=end+int(opening)
    row=dict(buy=q[i].Index,due=q[j].Index,sell=None,filled=False,delay=0,
             gross=0.,net=0.,double=0.,nodiv=0.,raw=0.,cash=0.,marks=[])
    if not getattr(q[i],ok): return row
    while j<len(q) and not getattr(q[j],ok): j+=1
    if j==len(q): raise ValueError(row)
    price=getattr(q[i],key)
    proceeds=getattr(q[j],key)
    cash=0.
    marks=[1/(1+fee)]
    for u in range(i+1,j+1):
        cash+=q[u].cash
        if u<j: marks.append((q[u].mark+cash)/(price*(1+fee)))
    def ret(f,dist):
        return (proceeds*(1-f)+dist)/(price*(1+f))-1
    net=ret(fee,cash)
    row.update(sell=q[j].Index,filled=True,delay=j-end-int(opening),gross=ret(0,cash),net=net,
               double=ret(2*fee,cash),nodiv=ret(fee,0.),raw=ret(0,0.),cash=cash,marks=marks+[1+net])
    return row

def ledger(k):
    a,data=tape(k)
    q=list(a.itertuples())
    days=list(a.index)
    @lru_cache(None)
    def get(i,j,late=False):
        return trade(q,i,j,FEE[k],late)
    records=[]
    for month,main,control,same in windows(days,k):
        records.append(dict(month=month,main=get(*main),control=[get(*z) for z in control],
                        weekday=[get(*z) for z in same],late=get(*main,True),
                        late_control=[get(*z,True) for z in control]))
    return records,data

def account(records):
    nav=peak=1.
    dd=0.
    occupied=''
    n=skips=0
    for r in records:
        t=r['main']
        if occupied>=t['buy']:
            skips+=1
            continue
        if not t['filled']: continue
        occupied=t['sell']
        n+=1
        for v in t['marks']:
            peak=max(peak,nav*v)
            dd=min(dd,nav*v/peak-1)
        nav*=1+t['net']
    return dict(n=n,skips=skips,nav=nav,cagr=nav**(12/len(records))-1,dd=dd)

def infer(x):
    n=len(x)
    u=x-x.mean()
    v=u@u+2*sum((1-j/7)*(u[:-j]@u[j:]) for j in range(1,7))
    assert v>0
    starts=np.random.default_rng(180).integers(n,size=(19999,(n+6)//7))
    stops=starts+np.minimum(7,n-np.arange(starts.shape[1])*7)
    prefix=np.r_[0,np.cumsum(np.r_[u,u[:7]])]
    null=(prefix[stops]-prefix[starts]).sum(axis=1)/n
    return dict(t=x.sum()/np.sqrt(v),p=float((1+sum(null>=x.mean()))/20000),
                ci=(x.mean()+np.quantile(null,[.025,.975])).tolist())

def summarize(records):
    def means(label,key):
        return np.array([np.mean([t[key] for t in r[label]]) if r[label] else np.nan for r in records])
    ctrl=means('control','gross')
    same=means('weekday','gross')
    gross,net,stressed,nodiv=[np.array([r['main'][z] for r in records]) for z in ('gross','net','double','nodiv')]
    late=np.array([r['late']['net'] for r in records])
    diff=net-ctrl
    full=np.array([all(t['filled'] and not t['delay'] for t in [r['main']]+r['control']) for r in records])
    post=np.array([r['month']>='2019-01' for r in records])
    allc=[t['gross'] for r in records for t in r['control']]
    worst=int(net.argmin())
    result=dict(n=len(records),start=records[0]['month'],end=records[-1]['month'],
        gross=gross.mean(),net=net.mean(),ctrl=ctrl.mean(),diff=diff.mean(),win=(net>0).mean(),
        risk_scaled=gross.mean()/np.std(allc,ddof=1),sigma=np.std(allc,ddof=1),
        worse_month=records[worst]['month'],worst=net[worst],
        same=np.nanmean(net-same),same_n=int(np.isfinite(same).sum()),paid=(net-means('control','net')).mean(),
        double=(stressed-ctrl).mean(),late=(late-means('late_control','gross')).mean(),
        trim=diff[np.argsort(net,kind='stable')[:-10]].mean(),full_n=int(full.sum()),
        full=diff[full].mean() if full.any() else None,nodiv=(nodiv-means('control','raw')).mean(),
        early=diff[~post].mean(),recent=diff[post].mean(),recent_n=int(post.sum()),
        recent_net=net[post].mean(),recent_inference=infer(diff[post]),recent_account=account([r for r in records if r['month']>='2019-01']),
        account=account(records),delayed=sum(r['main']['delay']>0 for r in records),
        longest=max(r['main']['delay'] for r in records),fills=sum(r['main']['filled'] for r in records),
        dividends=sum(r['main']['cash']>0 for r in records),**infer(diff))
    return result

def adjust(results):
    p=0.
    for i,(k,a) in enumerate(sorted(results.items(),key=lambda x:x[1]['p'])):
        p=max(p,min(1.,(len(results)-i)*a['p']))
        a['holm']=p
        a['watch']=bool(a['n']>=120 and a['fills']>=a['n']*.95 and a['net']>0 and a['diff']>=.001
            and a['t']>=3 and p<=.05 and min(a[z] for z in ['early','recent','double','late','trim','same'])>0
            and a['account']['nav']>1)

def run():
    import gzip
    results={}
    trades={}
    for k in MARKET:
        trades[k],info=ledger(k)
        results[k]=dict(data=info,**summarize(trades[k]))
    adjust(results)
    for k,a in results.items():
        print(k,a['n'],a['fills'],a['delayed'],a['longest'],*[round(a[z]*1e4,2) for z in
            ('gross','net','ctrl','diff','early','recent','double','late','trim','same','paid')],round(a['t'],3),a['holm'],a['watch'])
    files=sorted(DATA.glob('*.gz'))+[HERE/f for f in ['PLAN.md','DATA.md','capture.py','study180.py','distributions.py']]
    sources={p.name:hashlib.sha256(p.read_bytes()).hexdigest() for p in files}
    (HERE/'trades.json.gz').write_bytes(gzip.compress(json.dumps(trades,separators=(',',':'),allow_nan=False).encode(),mtime=0))
    (HERE/'results.json').write_text(json.dumps(dict(sources=sources,results=results),indent=2,allow_nan=False)+'\n')

if __name__=='__main__': run()
