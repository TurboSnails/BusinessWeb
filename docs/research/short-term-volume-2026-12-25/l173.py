"""Historical screen L-173. No post-cutoff stock quotes or fitted filters."""
from pathlib import Path
import sys, json, hashlib
import numpy as np
import pandas as pd

HERE=Path(__file__).resolve().parent
BASE=HERE.parent/'short-term-events-2026-12-25'
sys.path.insert(0,str(BASE))
from scan import Market, CUT, store, boot, holm, peer_mean, guard, ROOT, OLD

RULES=['P'+str(i) for i in range(8)]
PATHS=[HERE/'PLAN.md',HERE/'l173.py',BASE/'scan.py',OLD/'engine.py']


def raw_tape(m):
    df=pd.read_parquet(store.market_dir('cn')/'prices.parquet',
        columns=['code','date','volume','open','close','is_suspended'],
        filters=[('date','>=',m.days[0]),('date','<',CUT)])
    i=m.days.get_indexer(df.date)
    j=m.codes.get_indexer(df.code)
    assert i.min()>=0 and j.min()>=0 and m.days[-1]<pd.Timestamp('2023-11-01')
    live=(df.volume>0)&(df.open>0)&(df.close>0)&~df.is_suspended.fillna(True).astype(bool)
    v=np.full(m.c.shape,np.nan)
    v[i,j]=df.volume.where(live).to_numpy(float)
    sign=np.zeros(m.c.shape,np.int8)
    sign[i,j]=np.sign(df.close-df.open).where(live,0).to_numpy(np.int8)
    return v,sign


def patterns(v,sgn,c):
    """Matrices have time on axis 0, most recent at -1. No volume on a halt."""
    valid=np.isfinite(v)
    up,down=sgn[-10:]>0,sgn[-10:]<0
    inc,dec=v[1:]>v[:-1],v[1:]<v[:-1]
    a,b=up.sum(axis=0),down.sum(axis=0)
    u=np.where(up,v[1:],0.).sum(axis=0)
    d=np.where(down,v[1:],0.).sum(axis=0)
    pair=valid[-3:].all(axis=0)&down[-2]&up[-1]
    mixed=valid.all(axis=0)&(a>=3)&(b>=3)
    p0=pair&dec[-2]&inc[-1]
    p1=p0&(5*v[-2]<=4*v[-3])&(2*v[-1]>=3*v[-2])
    p2=mixed&(3*(up&inc).sum(axis=0)>=2*a)&(3*(down&dec).sum(axis=0)>=2*b)&(10*u*b>=13*d*a)
    p3=p2&up[-1]&inc[-1]
    hi,lo=c.max(axis=0),c.min(axis=0)
    low=(hi>lo)&(3*(c[-1]-lo)<=hi-lo)
    high=(hi>lo)&(3*(hi-c[-1])<=hi-lo)
    new=c[-1]>c[-21:-1].max(axis=0)
    return ([p0,p1,p2,p3,p2&down[-1]&dec[-1],p2&low,p2&high,p3&new],
            [pair,pair,mixed,mixed&up[-1],mixed&down[-1],mixed&low,mixed&high,mixed&up[-1]&new])


def ref_c(labels,allowed,values):
    n=np.bincount(labels[allowed],minlength=9)
    s=np.bincount(labels[allowed],weights=values[allowed],minlength=9)
    return (s/np.where(n>=5,n,np.nan))[labels]


def tercile(x):
    return np.argsort(np.argsort(x,kind='stable'),kind='stable')*3//len(x)


def mean(v):
    return np.mean(v) if len(v) else np.nan


def analyze(m,v,sgn):
    rows={k:[] for k in RULES}
    checks={k:[] for k in RULES[:1]+RULES[2:3]}
    last=np.full((len(RULES),len(m.codes)),-100)
    for t in np.flatnonzero((m.days>='2010-01-04')&(m.days<='2023-08-15')):
        idx=np.flatnonzero(m.pool[t]&np.isfinite(v[t-1])&np.isfinite(v[t]))
        if len(idx)<25:
            continue
        masks,bases=patterns(v[t-10:t+1,idx],sgn[t-10:t+1,idx],m.c[t-59:t+1,idx])
        labels=tercile(m.c[t,idx]/m.c[t-1,idx])*3+tercile(m.c[t,idx]/m.c[t-20,idx])
        g,n,s,st=m.legs(t,idx,t+6)
        lg,ln,_,lst=m.legs(t+1,idx,t+7)
        n1=m.legs(t,idx,t+2)[1]
        n10=m.legs(t,idx,t+11)[1]
        assert np.isfinite(g+n+s+lg+ln+n1+n10).all() and max(st.max(),lst.max())<3
        refs={key:(peer_mean(group[t,idx],g),peer_mean(group[t,idx],lg))
              for key,group in [('A',m.group),('B',m.ind)]}
        for k,(rule,pick,group) in enumerate(zip(RULES,masks,bases,strict=True)):
            if not pick.any():
                continue
            assert np.all(~pick|group)
            if rule in checks and m.days[t].year==2022:
                for i in np.flatnonzero(pick):
                    code=m.codes[idx[i]]
                    if code.startswith('600'):
                        checks[rule].append((m.days[t].strftime('%F'),code,g[i],n[i],int(st[i])))
            other=group&~pick
            refs['C']=(ref_c(labels,other,g),ref_c(labels,other,lg))
            paid=ref_c(labels,other,n)
            use=pick.copy()
            for base,_ in refs.values():
                use &= np.isfinite(base)
            first=pick&(last[k,idx]<=t-5)
            last[k,idx[first]]=t
            row=dict(day=m.days[t],signals=int(pick.sum()),n=int(use.sum()),raw_net=mean(n[pick]),
                     raw_gross=mean(g[pick]),raw_missing=int((st[pick]==1).sum()))
            if use.any():
                active=use&(st!=1)
                row.update(gross=mean(g[use]),net=mean(n[use]),stress=mean(s[use]),late=mean(ln[use]),
                           one=mean(n1[use]),ten=mean(n10[use]),miss=(st[use]==1).sum(),
                           stuck=(st[use]==2).sum(),wins=(n[active]>0).sum(),filled=active.sum(),
                           first=mean(n[first&use]),paid=mean(n[use]-paid[use]))
                for key,(base,late) in refs.items():
                    diff=n-base
                    row.update({key:mean(diff[use]),key+'_double':mean(s[use]-base[use]),
                        key+'_late':mean(ln[use]-late[use]),key+'_explore':mean(diff[use&m.explore[idx]]),
                        key+'_validate':mean(diff[use&~m.explore[idx]]),key+'_first':mean(diff[first&use]),
                        key+'_loss':mean(diff[use]-(1+n[use])*(st[use]==2))})
            rows[rule].append(row)
    return {k:pd.DataFrame(v).set_index('day') for k,v in rows.items()},checks


def summarize(frame,cal):
    f=frame[frame.n>0]
    x=dict(signals=int(frame.signals.sum()),n=int(f.n.sum()),days=len(f),raw_net=frame.raw_net.mean(),
           raw_gross=frame.raw_gross.mean(),no_buy=int(f.miss.sum()),stuck=int(f.stuck.sum()),
           win=f.wins.sum()/f.filled.sum(),coverage=f.n.sum()/frame.signals.sum(),
           **{k:f[k].mean() for k in ['gross','net','stress','one','ten','late','paid','first']})
    x['yearly']=f[['gross','net','A','B','C','paid']].groupby(f.index.year).mean().to_dict('index')
    passed=x['net']>0 and x['coverage']>=.8 and len(f)>=100
    for key in 'ABC':
        z=f[key]
        a=boot(z,pd.Series(1.,index=f.index),cal,5)
        a.update(early=z[z.index.year<2017].mean(),recent=z[z.index.year>=2017].mean(),
                 skip10=z.drop(z.nlargest(10).index).mean())
        for k in ['double','late','explore','validate','first','loss']:
            a[k]=f[key+'_'+k].mean()
        passed=passed and a['mean']>=.0025 and (a['t_hac'] or 0)>=3 and all(
            a[k]>0 for k in ['early','recent','skip10','double','late','explore','validate'])
        x[key]=a
    x['screen']=bool(passed)
    x['p']=max(x[key]['p_boot'] for key in 'ABC')
    x['C_equal_cost']=boot(f.paid,pd.Series(1.,index=f.index),cal,5)
    return x


def run():
    m=Market()
    print('market',m.days[-1],flush=True)
    v,sgn=raw_tape(m)
    frames,checks=analyze(m,v,sgn)
    summary={k:summarize(f,m.days) for k,f in frames.items()}
    for k,p in holm({k:v['p'] for k,v in summary.items()}).items():
        a=summary[k]
        a.update(holm=p,watch=bool(p<=.05 and a['screen']))
        print(k,a['signals'],a['n'],*[round(y*100,3) for y in [a['gross'],a['net'],a['C']['mean'],a['paid']]],a['watch'])
    audit={}
    for k,data in checks.items():
        key=''.join(f'{d},{c}\n' for d,c,*_ in sorted(data))
        audit[k]=dict(n=len(data),sha256=hashlib.sha256(key.encode()).hexdigest(),
                      gross=mean([a[2] for a in data]),net=mean([a[3] for a in data]),
                      missing=sum(a[4]==1 for a in data),stuck=sum(a[4]==2 for a in data))
    out=dict(source=hashlib.sha256(b''.join(p.read_bytes() for p in PATHS)).hexdigest(),
             last_exit=str(m.days[m.last].date()),rules=summary,check=audit)
    (HERE/'results.json').write_text(json.dumps(out,indent=2,allow_nan=False,default=float)+'\n')


if __name__=='__main__':
    run()
