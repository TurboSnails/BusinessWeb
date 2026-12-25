"""Unadjusted ETF quotes. Price arrays and dividends are in thousandths of a yuan.
Fund units may change across splits. Deal only in long positions."""
import sys,bisect,math,statistics
from decimal import Decimal as D, ROUND_HALF_UP
import pandas as pd
import numpy as np
from fetch188 import HERE,PAIRS,gzip,json
sys.path[:0]=[str(HERE.parents[2]/'research-py'),str(HERE.parent/'short-term-theme-2026-12-23')]

FEE=.001
def load(name):
    return json.loads(gzip.decompress((HERE/(name+'.json.gz')).read_bytes()))
def milli(x):
    v=D(str(x))*1000
    assert v==int(v)
    return int(v)

class Market:
    def __init__(self,raw,mirror=None):
        self.closed=set()
        self.days=[v[0] for v in raw['510300']['rows']]
        assert self.days==sorted(set(self.days))
        self.cal=pd.DatetimeIndex(self.days)
        n=len(self.days)
        self.p={};self.med={};self.action={};self.limits={};self.checks={}
        for c,f in raw.items():
            rows={v[0]:v[1:] for v in f['rows']}
            assert len(rows)==len(f['rows']) and rows.keys()<=set(self.days)
            dist={v['ex']:D(str(v['per10']))*100 for v in f['actions']['dividends']}
            splits={}
            trading=sorted(rows)
            for s in f['actions']['splits']:
                if s['date']<trading[0]:continue
                effective=trading[bisect.bisect_right(trading,s['date'])]
                a,b=map(D,s['ratio'].split(':'))
                splits[effective]=b/a
            assert not set(splits)&set(dist) and dist.keys()<=rows.keys()
            quotes=mirror[c]['rows'] if mirror else rows
            amount=np.full(n,np.nan)
            p=[None]*n;lim=[None]*n;acts={}
            prev=None;diff=[[],[]]
            for i,d in enumerate(self.days):
                if d in dist or d in splits:acts[i]=(float(dist.get(d,0)),float(splits.get(d,1)))
                if d not in rows or d not in quotes:continue
                o,x,h,l,vol,val=rows[d]
                assert milli(l)<=min(milli(o),milli(x))<=max(milli(o),milli(x))<=milli(h)
                assert float(vol)>0 and float(val)>0
                price=tuple(map(milli,quotes[d][:2]))
                if min(price)<=0:continue
                for j,pr in enumerate(price):
                    if pr!=milli(rows[d][j]):diff[j].append(d)
                p[i]=price;amount[i]=float(val)
                if prev is not None:
                    ref=(D(prev)-dist.get(d,0))/splits.get(d,D(1))
                    ratio=D('.20') if c.startswith('588') else D('.10')
                    lim[i]=tuple(int((ref*(1+r)).to_integral_value(rounding=ROUND_HALF_UP)) for r in (-ratio,ratio))
                prev=price[1]
            self.p[c]=p
            self.limits[c]=lim
            self.action[c]=acts
            self.med[c]=pd.Series(amount).rolling(20).median().to_numpy()
            self.checks[c]=dict(start=trading[0],end=trading[-1],days=len(rows),split={d:float(x) for d,x in splits.items()},
                missing=sorted(rows.keys()-quotes.keys()),open_diff=diff[0],close_diff=diff[1])

def laggard(a0,b0,a1,b1):
    x=a1*b0
    y=b1*a0
    if 1000*max(x,y)<1005*min(x,y):return None
    return int(x>y),max(x,y)/min(x,y)-1

def signal(m,pair,t):
    if t<19:return None
    a,b=pair
    av={c:m.med[c][t] for c in pair}
    if not all(av[c]>=1e7 for c in pair):return None
    if any(t-5<k<=t for c in pair for k in m.action[c]):return None
    z=laggard(m.p[a][t-5][1],m.p[b][t-5][1],m.p[a][t][1],m.p[b][t][1])
    if not z:return None
    j,gap=z
    return dict(pick=pair[j],other=pair[1-j],liquid=min(pair,key=lambda c:(-av[c],c)),
                gap=gap,amount_a=av[a],amount_b=av[b])

def leg(m,c,i,j,col):
    units=1.;cash=0.
    for k,(dv,split) in sorted(m.action[c].items()):
        if i<k<=j:
            cash+=units*dv;units*=split
    return m.p[c][i][col],m.p[c][j][col],units,cash

def growth(v,ticks=0,fee=0.):
    entry,exit_price,units,cash=v
    return ((exit_price-ticks)*units*(1-fee)+cash)/((entry+ticks)*(1+fee))

def tradable(m,c,k,col,buy):
    if col==1 and (c,m.days[k]) in m.closed:return False
    if not m.p[c][k] or m.limits[c][k] is None:return False
    lo,hi=m.limits[c][k]
    return m.p[c][k][col]<hi if buy else m.p[c][k][col]>lo

def outcome(m,t,s,col=1):
    p,q=s['pick'],s['other']
    i=t+1;j=t+6
    has=lambda k:all(m.p[c][k] for c in [p,q])
    first=lambda c:growth(leg(m,c,t,i,1))
    correction=first(p)-first(q) if has(i) else None
    if not all(tradable(m,c,i,col,True) for c in [p,q]):
        return dict(fill=False,end=i,delay=0,stuck=False,first=correction,pick_ret=0.,liquid_ret=0.,
                    gross=0.,edge=0.,zero_tick=0.,two_ticks=0.,swap=0.,swap_ready=False)
    while j<min(t+27,len(m.days)) and not all(tradable(m,c,j,col,False) for c in [p,q]):j+=1
    stuck=j>=min(t+27,len(m.days))
    if stuck:
        j=min(t+26,len(m.days)-1)
        while not has(j):j-=1
    v,w=leg(m,p,i,j,col),leg(m,q,i,j,col)
    chosen=p!=s['liquid']
    a,b=growth(v),growth(w)
    r=growth(v,int(chosen),FEE)
    liquid=growth(w if chosen else v,0,FEE)
    # Buy back the original fund, accounting for its own change in units.
    able=tradable(m,q,i,col,False) and tradable(m,q,j,col,True) and not stuck
    tick=int(not chosen)
    swap=((w[0]-tick)*(1-FEE)*r*w[1]/((w[1]+tick)*(1+FEE))/w[0]-b) if able else 0.
    return dict(fill=True,end=j,delay=j-t-6,stuck=stuck,first=correction,pick_ret=r-1,liquid_ret=liquid-1,
                gross=a-b,edge=r-liquid,zero_tick=growth(v,0,FEE)-liquid,
                two_ticks=growth(v,2*int(chosen),FEE)-liquid,swap=swap,swap_ready=able)

def panel(m,key):
    pair=PAIRS[key]
    events=[]
    for t in range(19,len(m.days)-6):
        s=signal(m,pair,t)
        if s is None:continue
        z=outcome(m,t,s)
        nxt=outcome(m,t,s,0)
        events.append(dict(pair=key,t=t,day=m.days[t],buy=m.days[t+1],sell=m.days[z['end']] if z['fill'] else None,
            **s,**z,change=s['pick']!=s['liquid'],open_edge=nxt['edge'],open_fill=nxt['fill'],open_end=nxt['end']))
    return events

def sequence(rows):
    free=0;pick=base=1.;changed=0;trades=0;used=0
    for x in rows:
        x['taken']=x['t']>=free
        if not x['taken']:continue
        used+=1
        if x['fill']:
            trades+=1
            changed+=int(x['change'])
            free=x['end']
            pick*=1+x['pick_ret'];base*=1+x['liquid_ret']
    return dict(selected=used,trades=trades,changed=changed,pick=pick,liquid=base,increment=pick-base)

def evaluate(rows,cal):
    from engine import boot
    seq=sequence(rows)
    if not rows:return dict(n=0,p_boot=None,account=seq,screen=False)
    x=pd.DataFrame(rows)
    d=pd.DatetimeIndex(x.day)
    y=pd.Series(x.edge.to_numpy(),index=d)
    test=boot(y,pd.Series(1.,index=d),cal,5)
    mid=(x.t.iloc[0]+x.t.iloc[-1])//2
    def avg(a):
        return None if a.count()==0 else float(a.mean())
    metrics={k:avg(x[k]) for k in ['gap','pick_ret','liquid_ret','gross','edge','zero_tick','two_ticks','open_edge','swap','first']}
    metrics.update(pre=avg(x.edge[x.t<=mid]),post=avg(x.edge[x.t>mid]),trim=avg(x.edge.sort_values().iloc[:-10]),
                   changed_mean=avg(x.edge[x.change]),changed_gross=avg(x.gross[x.change]),win=avg(x.edge[x.change]>0))
    ok=len(x)>=100 and x.change.sum()>=30 and seq['trades']>=30 and seq['changed']>=10 and not x.stuck.any()
    ok=ok and (test['t_hac'] or 0)>=2.5 and all((metrics[k] or 0)>0 for k in ['pre','post','trim','two_ticks','open_edge'])
    return dict(**test,**metrics,n=len(x),first_day=x.day.iloc[0],last_day=x.day.iloc[-1],mid=cal[mid].date().isoformat(),
                changed=int(x.change.sum()),skipped=int((~x.fill).sum()),delayed=int((x.delay>0).sum()),stuck=int(x.stuck.sum()),
                no_swap=int((~x.swap_ready).sum()),account=seq,screen=bool(ok and seq['pick']>max(1,seq['liquid'])))

def holm(results):
    def p(k):
        v=results[k]['p_boot']
        return 1. if v is None else v
    floor=0
    for i,k in enumerate(sorted(results,key=p)):
        floor=max(floor,min(1.,p(k)*(len(results)-i)))
        results[k].update(holm=floor,watch=bool(floor<=.05 and results[k]['screen']))
def write(name,z):
    (HERE/(name+'.json')).write_text(json.dumps(z,indent=2,allow_nan=False)+'\n')
def main():
    m=Market(load('prices'))
    tests={};events=[]
    for k in PAIRS:
        rows=panel(m,k)
        tests[k]=evaluate(rows,m.cal)
        events+=rows
    holm(tests)
    for k,z in tests.items():
        print(k,z['n'],z.get('changed'),*[round((z.get(j) or 0)*1e4,2) for j in ['first','gross','zero_tick','edge','swap']],z.get('t_hac'),z['holm'],z['account'],z['watch'])
    write('results',dict(checks=m.checks,tests=tests))
    (HERE/'events.json.gz').write_bytes(gzip.compress(json.dumps(events,allow_nan=False,separators=(',',':')).encode(),mtime=0))
if __name__=='__main__':main()
