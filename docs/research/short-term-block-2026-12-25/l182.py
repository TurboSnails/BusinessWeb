"""L-182. A-share block trades. Read only pre-embargo prices. Offline by default."""
import sys
import datetime as dt
import hashlib
import json
import gzip
from pathlib import Path
import numpy as np
import pandas as pd
from fetch182 import HERE,FILE,START,END

UNLOCK=HERE.parent/'short-term-unlock-2026-12-25'
VOLUME=HERE.parent/'short-term-volume-2026-12-25'
sys.path[:0]=[str(UNLOCK),str(VOLUME)]
from l171 import Market,CUT,H,store,guard,holm,simulate,evaluate,benchmark,REFS,EARLIER,ROOT,OLD
from l173 import raw_tape,patterns

PATHS=[HERE/'PLAN.md',HERE/'l182.py',HERE/'fetch182.py',FILE,UNLOCK/'l171.py',VOLUME/'l173.py',
       EARLIER/'scan.py',EARLIER/'account.py',OLD/'engine.py']
RULES=['B'+str(i) for i in range(10)]

def source():
    doc=json.load(gzip.open(FILE))
    rows=[]
    start=START
    for g in doc['blocks']:
        assert dt.date.fromisoformat(g['start'])==start
        assert all(g['start']<=x[0]<=g['end'] for x in g['rows'])
        rows.extend(g['rows'])
        start=dt.date.fromisoformat(g['end'])+dt.timedelta(days=1)
    assert start==END+dt.timedelta(days=1) and len(rows)==doc['total']
    assert pd.Timestamp(start)<CUT<=pd.Timestamp('2023-11-01') and H==10
    return pd.DataFrame(rows,columns='day code price close premium buyer seller volume amount'.split())

def combine(raw):
    f=raw.copy()
    f['invalid']=(~f.buyer.isin([0,1])|~f.seller.isin([0,1])|
        ~(f[['price','close','volume','amount']]>0).all(axis=1)|
        ((f.price*f.volume-f.amount).abs()>.01*f.amount+1e-6))
    f['weighted']=f.amount*(f.price/f.close-1)
    f['netcash']=f.amount*(f.buyer-f.seller)
    f['paid']=f.amount*f.price
    g=f.groupby(['day','code'],sort=True)
    z=g.agg(close=('close','first'),nclose=('close','nunique'),bad=('invalid','max'),
            size=('price','size'),total=('amount','sum'),w=('weighted','sum'),paid=('paid','sum'),seat=('netcash','sum')).reset_index()
    z['bad'] |= z.nclose!=1
    z['premium']=z.w/z.total
    z['block_price']=z.paid/z.total
    return z

def matrix(m,field):
    a=pd.read_parquet(store.market_dir('cn')/'prices.parquet',columns=['date','code',field],
        filters=[('date','>=',m.days[0]),('date','<',CUT)])
    return a.pivot(index='date',columns='code',values=field).reindex(index=m.days,columns=m.codes).to_numpy(float)

def signal(z):
    buy=z.seat>.01
    prem=z.premium>1e-10
    deep=z.premium<=-.05+1e-10
    return [np.ones(len(z),bool),prem,deep,buy,z.seat<-.01,buy&prem,buy&deep,
            buy&(z.seat>=.1*z.adv),buy&(z.premium.abs()<=1e-10),buy&z.repeat]

def prepare(m,raw,close):
    z=combine(raw)
    z['t']=m.days.get_indexer(pd.to_datetime(z.day))
    z['j']=m.codes.get_indexer(z.code)
    audit=dict(rows=len(raw),same_visible_fields=int(raw.duplicated().sum()),groups=len(z),
               invalid=int(z.bad.sum()),missing_code=int((z.j<0).sum()),non_session=int((z.t<0).sum()))
    z=z[(z.t>=0)&(z.j>=0)].copy()
    local=close[z.t,z.j]
    z['match']=np.isfinite(local)&(np.abs(local-z.close)<=.005+1e-10)
    audit['missing_or_different_close']=int((~z.match).sum())
    valid=~z.bad&z.match
    prior=z.loc[valid&(z.seat>.01)].groupby('code').t.diff()
    z['repeat']=(z.t>=m.days.searchsorted(pd.Timestamp(START))+20)&(prior.reindex(z.index)<=20)
    z['usable']=valid&m.pool[z.t,z.j]
    audit.update(valid=int(valid.sum()),eligible=int(z.usable.sum()),last_exit=str(m.days[m.last].date()))
    return z,audit

def price(m,z):
    rows=[]
    for t,g in z.groupby('t'):
        x=g[g.usable].copy()
        if not len(x): continue
        stocks=np.flatnonzero(m.pool[t])
        local=np.searchsorted(stocks,x.j.to_numpy())
        other=~np.isin(stocks,g.j)
        r=m.c[t,stocks]/m.close_ff[t-1,stocks]-1
        v=m.amt[t,stocks]/m.adv[t,stocks]
        assert np.isfinite(r+v).all()
        q=lambda a:np.argsort(np.argsort(a,kind='stable'),kind='stable')*5//len(a)
        labels=[m.group[t,stocks],m.ind[t,stocks],q(r)*5+q(v)]
        x['r']=r[local]
        x['adv']=m.adv[t,x.j]
        for delay in (0,1):
            k=t+delay
            gross,net,stress,status=m.legs(k,stocks,k+1+H)
            assert np.isfinite(gross+net+stress).all() and not (status==3).any()
            if not delay:
                for field,values in zip(['gross','net','stress','status'],[gross,net,stress,status]):
                    x[field]=values[local]
            for ref,group in zip(REFS,labels):
                x[ref+('_late' if delay else '')]=(net-benchmark(group,other,gross))[local]
        rows.append(x)
    events=pd.concat(rows,ignore_index=True)
    events['day']=m.days[events.t]
    events['explore']=m.explore[events.j]
    for k,mask in zip(RULES,signal(events),strict=True):
        events[k]=mask
    assert events.day.max()<=pd.Timestamp(END) and not events.duplicated(['t','j']).any()
    return events

def matched(z):
    idx=['year','tier','up','market']
    c=z.loc[~z.hit].groupby(idx).buy.agg(['mean','size'])
    x=z.loc[z.hit].join(c[c['size']>=5],on=idx).dropna(subset=['mean'])
    return dict(total=len(z),buyers=int(z.buy.sum()),hits=int(z.hit.sum()),hit_buyers=int(z.loc[z.hit,'buy'].sum()),
        yes=z.loc[z.hit,'buy'].mean(),no=z.loc[~z.hit,'buy'].mean(),pairs=len(x),
        treated=x.buy.mean(),control=x['mean'].mean(),difference=(x.buy-x['mean']).mean())

def directions(m,events):
    v,sign=raw_tape(m)
    i=events.t.to_numpy()
    j=events.j.to_numpy()
    idx=i[None,:]+np.arange(-10,1)[:,None]
    # P0 and P2 only use the volume and sign arrays. Include prices for the shared P3-P7 code.
    select,base=patterns(v[idx,j],sign[idx,j],m.c[i[None,:]+np.arange(-59,1)[:,None],j])
    out={}
    z=events[['day','code','seat']].copy()
    z['year']=z.day.dt.year
    z['market']=np.select([z.code.str.startswith('6'),z.code.str.startswith(('0','3'))],['SH','SZ'],default='other')
    z['up']=events.r>0
    z['tier']=np.select([events.B2,events.B1,events.premium.abs()<=1e-10],['deep','premium','par'],default='mild')
    z['buy']=events.B3
    z['direction']=events.B3|events.B4
    for k in [0,2]:
        assert not (select[k]&~base[k]).any()
        eligible=base[k]&(z.market!='other')
        z['hit']=select[k]
        group=z[eligible&z.direction]
        out['P'+str(k)]=dict(base=int(eligible.sum()),neutral=int((eligible&~z.direction).sum()),
            hit_total=int((eligible&z.hit).sum()),**matched(group))
        events['P'+str(k)]=select[k]
        events['base'+str(k)]=base[k]
    return out

def run():
    m=Market()
    z,audit=prepare(m,source(),matrix(m,'close'))
    print('coverage',audit,flush=True)
    ev=price(m,z)
    assert len(ev)==audit['eligible']
    check=directions(m,ev)
    print('direction',check,flush=True)
    ref=matrix(m,'ref_close')
    op=matrix(m,'open')
    i=ev.t.to_numpy()+1
    j=ev.j.to_numpy()
    clean=(np.abs(ref[i,j]-ev.close)<=.005+1e-10)&(ev.status!=1)
    ev['gap']=np.where(clean,op[i,j]/ev.block_price-1,np.nan)
    ev['open_vs_close']=np.where(clean,op[i,j]/ev.close-1,np.nan)
    ev.to_csv(HERE/'events.csv.gz',index=False,compression=dict(method='gzip',mtime=0))
    out={}
    for key in RULES:
        e=ev[ev[key]]
        a=evaluate(e,m.days)
        a['account']=simulate(m,e,ref,op)
        a['quote']=dict(n=int(e.gap.count()),mean=e.gap.mean(),median=e.gap.median(),open_vs_close=e.open_vs_close.mean())
        out[key]=a
        print(key,len(e),a['days'],a.get('net'),a['p'],a['account']['cagr'],flush=True)
    for key,p in holm({k:a['p'] for k,a in out.items()}).items():
        out[key].update(holm=p,candidate=bool(out[key]['screen'] and p<=.05))
    return dict(sha256=hashlib.sha256(b''.join(p.read_bytes() for p in PATHS)).hexdigest(),
                audit=audit,directions=check,results=out)

if __name__=='__main__':
    (HERE/'results.json').write_text(json.dumps(run(),indent=2,allow_nan=False,default=float)+'\n')
