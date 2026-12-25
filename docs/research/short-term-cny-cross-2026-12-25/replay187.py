"""L-187. Preserve local trading dates. Returns are fractions, cash per original unit."""
import gzip,json,bisect,math,statistics
from datetime import date
from pathlib import Path
import numpy as np
HOME=Path(__file__).resolve().parent
CN=HOME.parent/'etf-adjust-audit-2026-11-30/inputs-raw.json.gz'
CNY=json.loads((HOME.parent/'calendar-cn-2026-11-30/inputs.json').read_text())['cny']['dates']
OLD=json.loads((HOME.parent/'short-term-cny-etf-2026-12-25/results.json').read_text())
FEES={'CN':(.001,.001),'TW':(.001925,.002925)}
# Cross-checked against the two full distribution histories cited in RESULTS.
DIST={'0050':dict(zip(['2017-02-08','2018-01-29','2019-01-22','2020-01-31','2021-01-22',
                       '2022-01-21','2023-01-30','2024-01-17','2025-01-17','2026-01-22'],
                      [1.7,2.2,2.3,2.9,3.05,3.2,2.6,3.,2.7,1.])), '0051':{}}
def load(path):
    return json.loads(gzip.decompress(path.read_bytes()))
def cn():
    source=load(CN)
    out={}
    for code in ['510300','510500','512100']:
        keep=lambda d:d>='2014' and d[5:7]<='03'
        a=source['fhsp'][code]
        assert not any(keep(r['date']) for r in a['splits'])
        div={r['ex']:r['per10']/10 for r in a['dividends'] if keep(r['ex'])}
        out[code]={d:dict(o=o,c=c,div=div.get(d,0.),vol=None) for d,o,c,*_ in source['kline'][code+'_fqt0'] if keep(d)}
        assert div.keys()<=out[code].keys()
    return out

def tw():
    raw=load(HOME/'twse.json.gz')
    assert len(raw)==102
    out={code:{} for code in DIST}
    for key,z in sorted(raw.items()):
        ym,code=key.split('-')
        assert z['fields'][:7]==['日期','成交股數','成交金額','開盤價','最高價','最低價','收盤價']
        for r in z['rows']:
            y,m,d=map(int,r[0].split('/'))
            t=date(1911+y,m,d).isoformat()
            assert t.replace('-','')[:6]==ym and t not in out[code]
            vol=int(r[1].replace(',',''))
            if not vol or r[6].startswith('-'):
                out[code][t]=None
                continue
            o,h,l,c=[float(x.replace(',','')) for x in r[3:7]]
            assert 0<l<=min(o,c)<=max(o,c)<=h
            out[code][t]=dict(o=o,c=c,div=DIST[code].get(t,0.),vol=vol)
    for code,z in out.items():
        assert DIST[code].keys()<=z.keys()
    return out

def index(days,anchor):
    i=bisect.bisect_left(days,anchor)
    assert i>=4 and i+3<len(days) and days[i-1]<anchor<days[i]
    return i-4

def event(b,t,days,k,market,at='c',mult=1):
    window=days[k:k+7]
    if len(window)!=7 or any(not p.get(d) for p in [b,t] for d in window):return None
    buy,sell=(x*mult for x in FEES[market])
    def leg(p):
        rows=[p[d] for d in window]
        a=rows[0][at]
        e=rows[-1][at]
        # A position opened on the ex-date has no entitlement.
        dist=sum(x['div'] for x in rows[1:])
        gross=(e+dist)/a
        cash=(e*(1-sell)+dist)/(a*(1+buy))
        gross_path=[(rows[i]['c']+sum(r['div'] for r in rows[1:i+1]))/a for i in range(1,6)]
        path=[1]+[g/(1+buy) for g in gross_path]+[cash]
        dd=min(x/max(path[:j+1])-1 for j,x in enumerate(path))
        return dict(entry=a,exit=e,div=dist,gross=gross-1,cash=cash-1,dd=dd,
                    low=min(path)-1,vol=[rows[i]['vol'] for i in (0,-1)])
    base,mid=leg(b),leg(t)
    diff=(1+mid['cash'])*(1-sell)/(1+buy)-(1+base['gross'])
    return dict(start=window[0],end=window[-1],base=base,mid=mid,net=diff,
                gross=mid['gross']-base['gross'],price_only=(mid['exit']/mid['entry'])*((1-sell)/(1+buy))**2-base['exit']/base['entry'])

def segments(q,days,k):
    r=[q[d] for d in days[k:k+7]]
    # Add accrued cash to every valuation, so factors telescope without reinvestment.
    v=[r[0]['c'],r[3]['c']+sum(a['div'] for a in r[1:4]),
       r[4]['o']+sum(a['div'] for a in r[1:5]),r[6]['c']+sum(a['div'] for a in r[1:])]
    return [y/x-1 for x,y in zip(v,v[1:])]

def measure(b,t,days,anchor,market):
    k=index(days,anchor)
    main=event(b,t,days,k,market)
    if main is None:return None
    alt=event(b,t,days,k+1,market,'o')
    controls={}
    for j in range(len(days)-6):
        if abs(j-k)<=6:continue
        c=event(b,t,days,j,market)
        if c is not None:controls[j-k]=c['net']
    nearby=statistics.mean([controls[-7],controls[7]]) if {-7,7}<=controls.keys() else None
    seg=[x-y for x,y in zip(segments(t,days,k),segments(b,days,k))]
    return dict(**main,cny=anchor,last=days[k+3],resume=days[k+4],segments=seg,
        double=event(b,t,days,k,market,mult=2)['net'],next_open=alt and alt['net'],
        nearby=nearby,quarter=statistics.mean(controls.values()),
        percentile=statistics.mean(int(x<main['net']) for x in controls.values()),controls=controls)

def describe(a):
    z=[x for x in a if x is not None]
    if not z:return dict(n=0,mean=None)
    return dict(n=len(z),mean=statistics.mean(z),median=statistics.median(z),worst=min(z),
                wins=sum(x>0 for x in z))

def summary(rows,market):
    net=[r['net'] for r in rows]
    ans={k:describe(r[k] for r in rows) for k in ['gross','price_only','net','double','next_open','nearby','quarter']}
    ans.update({k:describe(r['mid'][k] for r in rows) for k in ['cash','dd','low']})
    ans.update(early=describe(r['net'] for r in rows if r['cny']<'2017'),
               recent=describe(r['net'] for r in rows if r['cny']>='2017'),
               drop2=describe(sorted(net)[:-2]),near_diff=describe(r['net']-r['nearby'] for r in rows if r['nearby'] is not None),
               q_diff=describe(r['net']-r['quarter'] for r in rows),
               segments=[describe(r['segments'][j] for r in rows) for j in range(3)])
    rng=np.random.default_rng(187)
    dist=sum(rng.choice(list(r['controls'].values()),size=100000) for r in rows)
    ans['q_tail']=(1+int((dist>=sum(net)).sum()))/100001
    n=sum(x!=0 for x in net)
    wins=ans['net']['wins']
    ans['sign_p']=sum(math.comb(n,j) for j in range(wins,n+1))/2**n
    vals=np.random.default_rng(187).choice(net,size=(100000,len(net))).mean(axis=1)
    ans['ci']=np.quantile(vals,[.025,.975]).tolist()
    if market=='TW':
        ans['capacity']=describe(r['net'] for r in rows if min(r['mid']['vol'])>=100000)
        ans['watch']=bool(n>=12 and ans['sign_p']<=.05 and ans['ci'][0]>0 and
            all((ans[k]['mean'] or 0)>0 for k in ['early','recent','double','next_open','drop2','near_diff']))
    return ans

def run(q,market,base,code,start):
    b,t=q[base],q[code]
    rows=[]
    skipped=[]
    for d in CNY:
        y=d[:4]
        if int(y)<start:continue
        days=sorted(a for a in b.keys()|t.keys() if a[:4]==y)
        row=measure(b,t,days,d,market)
        if row is None:
            skipped.append(d)
            continue
        if market=='CN' and y>='2017':
            old=OLD[code]['years'][int(y)-2017]
            assert (row['start'],row['end'])==(old['entry'],old['exit'])
            for a in ['net','double','next_open']:assert abs(row[a]-old[a])<1e-10,(code,d,a,row[a],old[a])
        rows.append(row)
    return dict(base=base,target=code,skipped=skipped,stats=summary(rows,market),rows=rows)

def main():
    q=cn()
    z={c:run(q,'CN','510300',c,y) for c,y in [('510500',2014),('512100',2017)]}
    z['0051']=run(tw(),'TW','0050','0051',2010)
    for c,r in z.items():print(c,r['stats']['net'],r['stats']['near_diff'])
    (HOME/'results.json').write_text(json.dumps(z,indent=2,allow_nan=False)+'\n')
if __name__=='__main__':main()
