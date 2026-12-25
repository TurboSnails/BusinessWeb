"""L-177. Common market-state control, inference, and US panel reconciliation."""
from pathlib import Path
import sys
import math
import json
import hashlib
import numpy as np
import pandas as pd

HERE=Path(__file__).resolve().parent
sys.path[:0]=[str(HERE.parent/d) for d in ('short-term-dispersion-cross-2026-12-25',
    'short-term-dispersion-2026-12-25')]
import l172
import l170_dispersion as recent

CODES=['159915','510300','510500']
BRANCHES=['D','U','R']


def read(path):
    return pd.read_csv(HERE/path,index_col='date',parse_dates=['date'],float_precision='round_trip')


def digest():
    paths=['PLAN.md','cn177.py','study.py','cn.csv.gz','early/panel.csv.gz','modern/panel.csv.gz']
    return {k:hashlib.sha256((HERE/k).read_bytes()).hexdigest() for k in paths+[s+'.csv.gz' for s in CODES]}


def verify_us(name):
    if name=='early':
        r,close,unused=l172.historical()
        px=close
        start='1928-01-01'
    else:
        close,px,_=recent.load()
        r=close.pct_change(fill_method=None)
        start='2001-01-01'
    market=r.mean(axis=1)
    if name=='early':
        # Original French returns are exact integer basis points. A zero sum (1990-01-23)
        # must not be treated as a positive rebound because of floating-point noise.
        bp=r*10000
        assert (bp-bp.round()).abs().max().max()<1e-9
        market=bp.round().astype('int64').sum(axis=1)/(10000*r.shape[1])
    p=pd.DataFrame(dict(r=market,u=(r>0).mean(axis=1),
                        l=(close<close.shift(1).rolling(20).min()*(1-1e-12)).mean(axis=1)))
    p['p']=(1+p.r).cumprod()
    gross=lambda h:(px.shift(-h-5)/px.shift(-h)-1).mean(axis=1,skipna=False)
    p['gross'],p['late']=gross(1),gross(2)
    p['n']=p.p<p.p.shift(1).rolling(20).min()*(1-1e-12)
    lag=p.p.shift(1).rolling(20).apply(lambda x:np.argmin(x[::-1])+1,raw=True)
    p['j']=p.index[np.arange(len(p))-lag.fillna(0).astype(int)]
    p.loc[lag.isna(),'j']=pd.NaT
    sub=p.loc[start:].iloc[:-7]
    check=read(name+'/panel.csv.gz')
    assert sub.index.equals(check.index)
    assert (sub.n==check.n).all() and (sub.j==pd.to_datetime(check.j)).all()
    for k in ['r','p','u','l','gross','late']:
        np.testing.assert_allclose(sub[k],check[k],atol=1e-12,rtol=1e-11,err_msg=k)
    f=check[['gross','late']].copy()
    for field,base,fee in [('net','gross',.0005),('double','gross',.001),('late_net','late',.0005)]:
        f[field]=(1+f[base])*(1-fee)/(1+fee)-1
    f['end']=np.arange(len(f))+6
    f['filled']=True
    return p,f


def label(p):
    n=p.n.astype(bool)
    prior=pd.to_datetime(p.j)
    assert (prior.dropna()<prior.dropna().index).all()
    result=pd.DataFrame(index=p.index)
    for name,state,positive in [('D',n,p.l<prior.map(p.l)),('U',n,p.u>prior.map(p.u)),
                                 ('R',n.shift(1,fill_value=False)&(p.r>0),p.u>=2/3)]:
        result[name]=np.where(state,np.where(positive,1,-1),0)
    return result


def hac(x,y):
    assert x.index.equals(y.index) and not (x.notna()&y.notna()).any()
    if min(x.count(),y.count())<2:
        return dict(t=None,p=1.,se=None)
    u=((x-x.mean()).fillna(0)/x.count()-(y-y.mean()).fillna(0)/y.count()).to_numpy()
    v=u@u+2*sum((1-k/26)*(u[k:]@u[:-k]) for k in range(1,26))
    if v<=0:
        return dict(t=None,p=1.,se=None)
    t=(x.mean()-y.mean())/math.sqrt(v)
    return dict(t=t,p=.5*math.erfc(t/math.sqrt(2)),se=math.sqrt(v))


def sequential(f,select):
    occupied=-1
    returns=[]
    for i in np.flatnonzero(select):
        if i+1<=occupied or not f.filled.iloc[i]:
            continue
        returns.append(f.net.iloc[i])
        occupied=f.end.iloc[i]
    return dict(n=len(returns),total=np.prod(1+np.asarray(returns))-1)


def compare(f,k,split):
    x=f[k]==1
    y=f[k]==-1
    a,b=f[x],f[y]
    out=hac(f.net.where(x),f.gross.where(y))
    out.update(n=len(a),other=len(b),days=len(f),start=str(f.index[0].date()),last=str(f.index[-1].date()),
               missed=int((~a.filled).sum()),gross=a.gross.mean(),net=a.net.mean(),win=(a.net>0).mean(),
               control=b.gross.mean(),gap=a.net.mean()-b.gross.mean(),all_gap=a.net.mean()-f[~x].gross.mean(),
               skip10=a.net.sort_values().iloc[:-10].mean()-b.gross.mean(),double=a.double.mean()-b.gross.mean(),
               late=a.late_net.mean()-b.late.mean(),account=sequential(f,x))
    for name,mask in [('first',f.index.year<split),('last_half',f.index.year>=split)]:
        out[name]=f.loc[x&mask,'net'].mean()-f.loc[y&mask,'gross'].mean()
    return out


def finalize(rules):
    adj=0
    for i,(key,a) in enumerate(sorted(rules.items(),key=lambda row:row[1]['p'])):
        adj=min(1.,max(adj,a['p']*(len(rules)-i)))
        a['holm']=adj
        a['watch']=bool(min(a['n'],a['other'])>=100 and a['gap']>=.0025 and
          (a['t'] or 0)>=3 and adj<=.05 and all(a[h]>0 for h in
          ['net','all_gap','first','last_half','double','late','skip10']))


def run():
    rules={}
    signals=[]
    cn=read('cn.csv.gz')
    for name in CODES+['early','modern']:
        if name in CODES:
            p,f,split=cn,read(name+'.csv.gz'),2019
        else:
            p,f=verify_us(name)
            split=1965 if name=='early' else 2013
        assert p.index.is_unique and f.index.is_unique
        assert f.index.equals(p.loc[f.index[0]:f.index[-1]].index)
        states=label(p).loc[f.index]
        f=f.join(states)
        for k in BRANCHES:
            rule=name+'_'+k
            a=compare(f,k,split)
            print(rule,a['n'],a['other'],*[round(a[j]*100,3) for j in ['net','gap']],round(a['t'],2))
            rules[rule]=a
        if name not in CODES[1:]:
            signals.append(states.assign(panel='cn' if name in CODES else name))
    finalize(rules)
    pd.concat(signals).to_csv(HERE/'states.csv.gz',compression=dict(method='gzip',mtime=0))
    (HERE/'results.json').write_text(json.dumps(dict(hashes=digest(),rules=rules),allow_nan=False,indent=2)+'\n')


if __name__=='__main__':
    run()
