"""L-181. Close-to-close auction study with prior announcement required."""
from fetch181 import ROOT,BOND,FUNDS,load,read,save,gzip,json,hashlib
from study180 import tape,trade,account,windows
import numpy as np
import pandas as pd
from datetime import date,timedelta
from collections import defaultdict
from functools import lru_cache
import re

MAP={2:'SHY',3:'SHY',5:'IEI',7:'IEF',10:'IEF',20:'TLT',30:'TLT'}
DAYS=load('calendar')['days']['XNYS']
LOC={d:i for i,d in enumerate(DAYS)}
# L-180 main intervals from the common US calendar (including October 2012).
OVERLAP=set()
for month,(i,j),_,_ in windows(DAYS,'TLT'):
    OVERLAP.update(range(i,j))

def events():
    all_dates=defaultdict(set)
    keep=defaultdict(dict)
    omitted=[]
    for r in read('auctions')['rows']:
        if r['floating_rate']!='No' or r['inflation_index_security']!='No': continue
        y,m=re.fullmatch(r'(\d+)-Year(?: (\d+)-Month)?',r['security_term']).groups()
        term=int(y)+int(bool(m))
        day=r['auction_date']
        assert term in MAP and day in LOC
        all_dates[term].add(day)
        if not '2002-08'<=day<'2026-10': continue
        if (r['announcemt_date']>=day or 'null' in (r['pdf_filenm_announcemt'],r['pdf_filenm_comp_results'])
            or (term==5 and day<'2007-02')):
            omitted.append(day)
            continue
        keep[term].setdefault(day,[]).append(r)
    return keep,all_dates,omitted

def prices(k):
    if k!='IEI':
        a,_=tape(k)
    else:
        x=read(k)
        rows=x['rows']
        a=pd.DataFrame.from_dict(rows,orient='index',columns=['op','cl','hi','lo','volume'])
        assert list(a.index)==DAYS[LOC[min(rows)]:]
        a['cash']=[x['div'].get(d,0.) for d in a.index]
        assert set(x['div'])<=set(a.index)
        for f in ('op','cl'):
            a['ok_'+f]=(a.volume>0)&(a.op>0)&(a.cl>0)&a[f].between(a.lo,a.hi)
        a['mark']=a.cl.where(a.ok_cl).ffill()
    assert list(a.index)==DAYS[LOC[a.index[0]]:]
    return a

def intra(h,day,close):
    rows=[h.get(f'{day} {i:02}:30') for i in range(9,16)]
    if not ('2025-01'<=day<'2026-10') or not all(x and x[0] and x[0]>0 and x[4] and x[4]>0 for x in rows):
        return None
    a,b,c=rows[0][0],rows[3][0],rows[4][0]
    return [b/a-1,c/b-1,close/c-1]

def build(term,events,exclude):
    k=MAP[term]
    a=prices(k)
    q=list(a.itertuples())
    h=read(k+'_hour')['rows']
    offset=LOC[a.index[0]]
    @lru_cache(None)
    def one(day):
        j=LOC[day]
        i=j-offset
        t=trade(q,i,i+3,.0005)
        late=trade(q,i,i+3,.0005,True)
        return dict(day=day,main=t,late=late,eom=len(set(range(j,j+3))&OVERLAP),
                    intraday=intra(h,day,q[i].cl) if q[i].ok_cl else None)
    rows=[]
    for day,records in sorted(events.items()):
        other=[]
        for shift in [-4,-3,-2,-1,1,2,3,4]:
            d=(date.fromisoformat(day)+timedelta(weeks=shift)).isoformat()
            if d in LOC and d not in exclude and offset<=LOC[d]<=len(DAYS)-5 and abs(LOC[d]-LOC[day])>=3:
                other.append(one(d))
        t=one(day)
        regular=all(x['closing_time_comp']=='01:00 PM' for x in records)
        rows.append(dict(t,controls=other,cusips=[x['cusip'] for x in records],
            notices=[x['announcemt_date'] for x in records],regular=regular))
    return rows

def infer(months,diff):
    ix=pd.PeriodIndex(months,freq='M').asi8
    ix=ix-ix.min()
    n=int(ix.max()+1)
    cnt=np.bincount(ix)
    centered=np.bincount(ix,weights=diff-np.mean(diff))
    v=centered@centered+2*sum((1-j/7)*(centered[j:]@centered[:-j]) for j in range(1,7))
    assert v>0
    starts=np.random.default_rng(181).integers(n,size=(19999,(n+6)//7))
    ends=starts+np.minimum(7,n-np.arange(starts.shape[1])*7)
    def block(x):
        cs=np.r_[0,np.cumsum(np.r_[x,x[:7]])]
        return (cs[ends]-cs[starts]).sum(axis=1)
    f=block(cnt)
    u=block(centered)[f>0]/f[f>0]
    return dict(months=n,t=float(diff.sum()/np.sqrt(v)),p=float((1+(u>=diff.mean()).sum())/(1+len(u))))

def subset(x):
    return dict(n=len(x),mean=float(np.mean(x)) if len(x) else None)

def profiles(rows):
    res=[]
    for r in rows:
        if not (r['regular'] and r['intraday']): continue
        controls=[x['intraday'] for x in r['controls'] if x['intraday']]
        if controls: res.append([r['intraday'],np.mean(controls,axis=0)])
    if not res: return dict(n=0)
    x,y=np.array(res).mean(axis=0)
    return dict(n=len(res),main=x.tolist(),control=y.tolist(),diff=(x-y).tolist())

def summarize(rows):
    matched=[r for r in rows if r['controls']]
    def mean(r,which='main',field='gross',clean=False):
        return np.mean([x[which][field] for x in r['controls'] if not clean or not x['eom']])
    gross,net,cost=[np.array([r['main'][f] for r in matched]) for f in ('gross','net','double')]
    other=np.array([mean(r) for r in matched])
    paid=np.array([mean(r,field='net') for r in matched])
    late=np.array([r['late']['net']-mean(r,'late') for r in matched])
    delta=net-other
    recent=np.array([r['day']>='2015' for r in matched])
    overlap=np.array([r['eom']>0 for r in matched])
    clean=[r['main']['net']-mean(r,clean=True) for r in matched if not r['eom'] and any(not x['eom'] for x in r['controls'])]
    months=[r['day'][:7] for r in matched]
    acct=account(rows)
    stats=infer(months,delta)
    return dict(n=len(rows),unmatched=len(rows)-len(matched),start=months[0],last=months[-1],
        fills=sum(r['main']['filled'] for r in rows),delays=sum(r['main']['delay']>0 for r in rows),
        gross=gross.mean(),net=net.mean(),ctrl=other.mean(),paid=(net-paid).mean(),diff=delta.mean(),
        late=late.mean(),double=(cost-other).mean(),trim=delta[np.argsort(net,kind='stable')[:-10]].mean(),
        early=subset(delta[~recent]),recent=subset(delta[recent]),clean=subset(clean),overlap=subset(net[overlap]),
        outside=subset(net[~overlap]),account=dict(n=acct['n'],skips=acct['skips'],nav=acct['nav'],
        dd=acct['dd'],cagr=acct['nav']**(12/stats['months'])-1),win=float(np.mean(net>0)),worst=net.min(),
        hour=profiles(rows),**stats)

def run():
    keep,exclude,omitted=events()
    trades={t:build(t,keep[t],exclude[t]) for t in MAP}
    out={t:summarize(rows) for t,rows in trades.items()}
    p=0.
    for j,(term,s) in enumerate(sorted(out.items(),key=lambda x:x[1]['p'])):
        p=max(p,min(1,(len(out)-j)*s['p']))
        s['holm']=p
        s['watch']=bool(s['n']-s['unmatched']>=120 and s['net']>0 and s['diff']>=.001 and s['t']>=3
            and p<=.05 and all(s[k]['n']>=30 and s[k]['mean']>0 for k in ('early','recent'))
            and min(s[k] for k in ['double','late','trim'])>0 and s['clean']['n']>=50
            and s['clean']['mean']>0 and s['account']['nav']>1)
        print(term,s['n'],s['unmatched'],s['fills'],s['delays'],*[round(s[k]*10000,2) for k in ['gross','net','ctrl','diff','paid','double','late','trim']],s['clean'],s['t'],p,s['watch'])
    save('trades',trades)
    paths=[ROOT/f for f in ['PLAN.md','study181.py','fetch181.py','IEI.json.gz','auctions.json.gz']]+[ROOT/(k+'_hour.json.gz') for k in FUNDS]
    paths+=[BOND/'study180.py',BOND/'capture.py']+sorted((BOND/'data').glob('*.gz'))
    paths+=[ROOT/'ATTRIBUTION.md',ROOT/'attribution181.py',BOND/'trades.json.gz',ROOT/'notice_verified.json']
    src={str(p.relative_to(ROOT.parent)):hashlib.sha256(p.read_bytes()).hexdigest() for p in paths}
    summary=dict(inputs=src,results=out,omitted=omitted,combined_hour=profiles(sum(trades.values(),[])))
    (ROOT/'results.json').write_text(json.dumps(summary,indent=2,allow_nan=False)+'\n')
    print(summary['combined_hour'])

if __name__=='__main__':run()
