"""Post-hoc cash accounting only. No signal search and no reinvestment on sale day."""
import json
import gzip
import numpy as np
import pandas as pd
from study import HERE, CODES, BRANCHES, read
from cn177 import RAW,prices,FEE


def cashbook(bars,flags,parts):
    cash=np.full(parts,1./parts)
    shares=np.zeros(parts)
    entry=np.full(parts,-1)
    basis=cash.copy()
    fills={}
    skipped=[]
    blocked=[]
    nav=[1.]
    exposure=[]
    concurrency=[]
    for i,b in enumerate(bars):
        full=shares>0
        shares*=b.split
        cash+=shares*b.cash
        if b.op and b.op>b.ref*.905+1e-12:
            for j in np.flatnonzero(full&(i>=entry+5)):
                cash[j]+=shares[j]*b.op*(1-FEE)
                shares[j]=0
                fills[int(entry[j]-1)]=dict(exit=i,net=cash[j]/basis[j]-1)
        t=i-1
        if 0<=t<len(flags) and flags[t]:
            j=t%parts
            if not b.op or b.op>=b.ref*1.095-1e-12:
                blocked.append(t)
            elif full[j]:
                skipped.append(t)
            else:
                basis[j]=cash[j]
                entry[j]=i
                shares[j]=cash[j]/(b.op*(1+FEE))
                cash[j]=0
        value=shares.sum()*(b.cl or b.ref)
        nav.append(cash.sum()+value)
        exposure.append(value/nav[-1])
        concurrency.append(int((shares>0).sum()))
    assert not shares.any() and len(fills)+len(skipped)+len(blocked)==sum(flags)
    a=dict(n=len(fills),skipped=len(skipped),blocked=len(blocked),total=nav[-1]-1,
           dd=float((nav/np.maximum.accumulate(nav)-1).min()),exposure=np.mean(exposure),peak_slots=max(concurrency))
    return a,fills,skipped,np.array(nav[1:])


def run():
    raw=json.load(gzip.open(RAW))
    days=[z[0] for z in raw['kline']['510300_fqt0'] if '2013-04-01'<=z[0]<='2023-09-28']
    states=read('states.csv.gz').query("panel=='cn'")
    stats=json.loads((HERE/'results.json').read_text())['rules']
    output={}
    curves=pd.DataFrame(index=days)
    for code in CODES:
        bars=prices(raw,code,days)
        if code=='159915':
            bars[days.index('2021-02-09')].op=None
        f=read(code+'.csv.gz')
        assert states.index.equals(f.index)
        for k in BRANCHES:
            key=code+'_'+k
            mask=(states[k]==1).to_numpy()
            cut=max(len(f)+5,int(f.end[mask].max()))
            hits=f.loc[mask]
            a=dict(in2015=int((hits.index.year==2015).sum()),
                   other_net=hits.net[hits.index.year!=2015].mean(),
                   other_gap=hits.net[hits.index.year!=2015].mean()-f.gross[(f.index.year!=2015)&(states[k]==-1)].mean())
            for slots in (1,6):
                info,traded,missed,curve=cashbook(bars[:cut+1],mask,slots)
                for t,row in traded.items():
                    assert f.filled.iloc[t] and f.end.iloc[t]==row['exit']
                    assert abs(row['net']-f.net.iloc[t])<1e-12
                if slots==1:
                    assert info['n']==stats[key]['account']['n']
                    assert abs(info['total']-stats[key]['account']['total'])<1e-12
                info.update(taken_mean=f.net.iloc[list(traded)].mean(),
                            omitted_mean=f.net.iloc[missed].mean() if missed else None)
                a[str(slots)]=info
                curves[key+'_'+str(slots)]=pd.Series(curve,index=days[:cut+1])
            output[key]=a
            print(key,'single/six',*[round(a[str(m)]['total']*100,2) for m in [1,6]],
                  'outside 2015',round(a['other_gap']*100,3))
    (HERE/'audit.json').write_text(json.dumps(output,indent=2,allow_nan=False)+'\n')
    curves.dropna(how='all').to_csv(HERE/'nav.csv.gz',index_label='date',compression=dict(method='gzip',mtime=0))


if __name__=='__main__':
    run()
