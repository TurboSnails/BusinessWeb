"""L-172. Hold the dispersion rule fixed and change period and market."""
from pathlib import Path
import sys
import gzip
import json
import math
import zipfile
import hashlib
import numpy as np
import pandas as pd

HERE=Path(__file__).resolve().parent
sys.path.insert(0,str(HERE.parent/'short-term-flow-2026-12-25'))
from panel import adjust, QUOTES

US=HERE.parents[2]/'data-raw/short-term-dispersion/12daily.zip'
CODES='159928 159939 512010 512200 512400 512660 512800 512880 512980'.split()


def historical():
    rows=[]
    with zipfile.ZipFile(US) as z,z.open(z.namelist()[0]) as f:
        for line in f:
            if b'Average Value Weighted Returns -- Daily' in line:
                break
        cols=next(f).decode().strip().split(',')[1:]
        assert len(cols)==12
        for line in f:
            if not line[:8].isdigit() or line[:4]>b'2000':
                break
            rows.append(line.decode().strip().split(','))
    # Raw daily percentages, not compounded levels, determine ties and the sign.
    v=pd.DataFrame(rows,columns=['date',*cols])
    v.index=pd.to_datetime(v.pop('date'),format='%Y%m%d')
    r=v.astype(float)/100.
    assert r.index.is_unique and r.index.is_monotonic_increasing and r.index.max().year==2000
    assert r.notna().all().all() and (r>-.9999).all().all()
    return r,(1+r).cumprod(),pd.DataFrame(0.,index=r.index,columns=r.columns)


def china():
    raw=json.loads(gzip.decompress(QUOTES.read_bytes()))
    dates=pd.Index([x[0] for x in raw['kline']['510300_fqt0'] if x[0]>='2018-02'])
    data={c:adjust(raw['kline'][c+'_fqt0'],pd.Series(1.,index=dates),raw['fhsp'][c],dates) for c in CODES}
    def frame(k):
        return pd.DataFrame({c:x[k] for c,x in data.items()}).set_axis(pd.to_datetime(dates))
    c=frame('close')
    return c/c.ffill().shift()-1,frame('open'),frame('gap')


def signals(r):
    std=r.std(axis=1,ddof=0,skipna=False)
    past=std.dropna().shift().rolling(252).quantile(.9).reindex(std.index)
    return pd.DataFrame(dict(valid=past.notna(),cutoff=past,trigger=std>past,
        up=r.mean(axis=1,skipna=False).round(13)>0,year=r.index.year,day=np.arange(len(r))),index=r.index)


def returns(px,gap,entry):
    px,gap=np.asarray(px),np.asarray(gap)
    i=entry[:,None]
    j=np.arange(px.shape[1])
    buy=(gap[i,j]<.095)&np.isfinite(px[i,j])
    sell=np.broadcast_to(i+5,buy.shape).copy()
    while True:
        blocked=buy & ~((gap[sell,j]>-.095)&np.isfinite(px[sell,j]))
        if not blocked.any():
            break
        sell[blocked]+=1
        assert sell.max()<len(px)
    return np.where(buy,px[sell,j]/px[i,j]-1,0.),buy,sell>(i+5)


def trades(panel,first,lag,events_only=True):
    r,px,gap=panel
    s=signals(r)
    x=s.loc[(s.index.year>=first)&s.valid&(s.day<len(s)-lag-5)].copy()
    t=x.day.to_numpy()
    chosen=np.argsort(r.to_numpy()[t],axis=1,kind='stable')[:,:2]
    g,buy,delay=returns(px,gap,t+lag)
    pick=lambda a:np.take_along_axis(a,chosen,axis=1)
    x['gross']=pick(g).mean(axis=1)
    x['no_buy']=pick(~buy).sum(axis=1)
    x['late_exit']=pick(delay).sum(axis=1)
    x['A']=g.mean(axis=1)
    x['B']=x.gross.mask(x.trigger).groupby([x.year,x.up]).transform('mean')
    assert x.notna().all().all()
    return x[x.trigger] if events_only else x


def contrast(x,ref):
    z=x.net-x[ref]
    resid=np.zeros(x.day.max()+1)
    resid[x.day]=z-z.mean()
    v=resid@resid+2*sum((1-k/11)*(resid[:-k]@resid[k:]) for k in range(1,11))
    t=z.sum()/np.sqrt(v)
    best=z.groupby(x.year).sum().idxmax()
    return dict(edge=z.mean(),t=t,p=math.erfc(t/np.sqrt(2))/2,best=int(best),
                omit=z[x.year!=best].mean())


def stats(panel,first,split,fee):
    samples={lag:trades(panel,first,lag) for lag in [1,2]}
    rows={}
    for mode in ['all','nonpositive']:
        out={}
        for name,k,cost in [('base',1,fee),('double',1,2*fee),('late',2,fee)]:
            x=samples[k].copy()
            if mode=='nonpositive':
                x=x[~x.up].copy()
            x['net']=(1+x.gross)*(1-cost)/(1+cost)-1
            out[name]=dict(n=len(x),win=(x.net>0).mean(),net=x.net.mean(),gross=x.gross.mean(),
                missed=int(x.no_buy.sum()),delayed=int(x.late_exit.sum()))
            for ref in ['A','B']:
                a=contrast(x,ref)
                z=x.net-x[ref]
                a.update(early=z[x.year<split].mean(),later=z[x.year>=split].mean())
                out[name][ref]=a
        main=out['base']
        out['p']=max(main[k]['p'] for k in 'AB')
        out['screen']=bool(main['n']>=100 and main['net']>0 and all(main[k]['t']>=3 and
               min(main[k]['early'],main[k]['later'],main[k]['omit'],out['double'][k]['edge'],
                   out['late'][k]['edge'])>0 for k in 'AB'))
        rows[mode]=out
    return rows


def run():
    results={'us':stats(historical(),1928,1965,.0005),'cn':stats(china(),2020,2023,.001)}
    tests=sorted([x for group in results.values() for x in group.values()],key=lambda x:x['p'])
    p=0.
    for i,x in enumerate(tests):
        p=max(p,min(1.,x['p']*(len(tests)-i)))
        x.update(holm=p,watch=x['screen'] and p<=.05)
    out={'hashes':{p.name:hashlib.sha256(p.read_bytes()).hexdigest() for p in [US,QUOTES,HERE/'PLAN.md']},
         'results':results}
    (HERE/'results.json').write_text(json.dumps(out,indent=2,allow_nan=False)+'\n')
    for k,v in results.items():
        for mode,row in v.items():
            a=row['base']
            print(k,mode,a['n'],a['net'],a['A'],a['B'],row['holm'],row['watch'])


if __name__=='__main__':
    run()
