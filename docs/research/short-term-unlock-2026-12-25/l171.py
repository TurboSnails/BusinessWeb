"""L-171, historical exploration only. No reading of individual prices on/after lockbox start."""
from pathlib import Path
from hashlib import sha256
import json
import sys
import subprocess
import numpy as np
import pandas as pd

HERE=Path(__file__).resolve().parent
EARLIER=HERE.parent/'short-term-events-2026-12-25'
sys.path.insert(0,str(EARLIER))
from scan import Market, CUT, H, holm, guard, boot, store, ROOT, OLD
from account import simulate

START,END=pd.Timestamp('2010-01-04'),pd.Timestamp('2023-08-15')
TYPES=['定向增发机构配售股份','首发原股东限售股份','股权激励限售股份','首发机构配售股份']
RULES=[f'U{i}' for i in range(10)]
REFS=['style','industry','tape']
PATHS=[HERE/'PLAN.md',HERE/'l171.py',EARLIER/'scan.py',EARLIER/'account.py',OLD/'engine.py']


def lift_data():
    assert END<CUT<=pd.Timestamp('2023-11-01') and H==10
    a=pd.read_parquet(store.market_dir('cn')/'lift_stage.parquet',
        columns=['code','free_date','free_shares','free_type'],
        filters=[('free_date','>=',START),('free_date','<=',END)])
    assert not a.duplicated(['free_date','code']).any() and a.free_date.max()<=END
    return a


def signals(kind,rel,volume,gap,ret):
    return [np.ones(len(kind),bool),*[kind==k for k in TYPES],
            (volume>=1.5)&(rel>=0),(volume>=1.5)&(rel<0),
            (volume<=.8)&(rel>=0),(volume<=.8)&(rel<0),(gap<=-.02)&(ret>=0)]


def benchmark(label,in_pool,profit):
    n=np.bincount(label[in_pool],minlength=label.max()+1)
    total=np.bincount(label[in_pool],weights=profit[in_pool],minlength=len(n))
    return (total/np.where(n>=5,n,np.nan))[label]


def price(m,raw):
    z=raw.copy()
    z['t']=m.days.get_indexer(z.free_date)
    z['j']=m.codes.get_indexer(z.code)
    audit=dict(records=len(z),missing_code=int((z.j<0).sum()),non_session=int((z.t<0).sum()))
    rows=[]
    for t,g in z[(z.t>=0)&(z.j>=0)].groupby('t'):
        stocks=np.flatnonzero(m.pool[t])
        active=g[(g.free_shares>0)&g.free_type.notna()&m.pool[t,g.j]]
        if active.empty:
            continue
        local=np.searchsorted(stocks,active.j.to_numpy())
        other=~np.isin(stocks,g.j)
        prior=m.close_ff[t-1,stocks]
        r=m.c[t,stocks]/prior-1
        vol=m.amt[t,stocks]/m.adv[t,stocks]
        gap=m.o[t,stocks]/prior-1
        assert np.isfinite(r+vol+gap).all()
        # Same size/momentum and industry definitions as L-162. Tape ranks with code tie-breaks.
        q=lambda x: np.argsort(np.argsort(x,kind='stable'),kind='stable')*5//len(x)
        labels=[m.group[t,stocks],m.ind[t,stocks],q(r)*5+q(vol)]
        masks=signals(active.free_type.to_numpy(),(r-r.mean())[local],vol[local],gap[local],r[local])
        x=active[['t','j']].copy().reset_index(drop=True)
        for delay in (0,1):
            k=t+delay
            gross,net,stress,status=m.legs(k,stocks,k+1+H)
            assert np.isfinite(gross+net+stress).all() and not (status==3).any()
            if not delay:
                for field,values in zip(['gross','net','stress','status'],[gross,net,stress,status]):
                    x[field]=values[local]
            for ref,group in zip(REFS,labels):
                edge=net-benchmark(group,other,gross)
                x[ref+('_late' if delay else '')]=edge[local]
        for key,mask in zip(RULES,masks,strict=True):
            if mask.any():
                rows.append(x.loc[mask].assign(rule=key))
    events=pd.concat(rows,ignore_index=True)
    events['day']=m.days[events.t]
    events['explore']=m.explore[events.j]
    assert events.day.max()<=END and not events.duplicated(['t','j','rule']).any()
    audit.update(eligible=int((events.rule=='U0').sum()),last_exit=str(m.days[m.last].date()))
    return events,audit


def evaluate(e,cal):
    use=e.dropna(subset=REFS)
    daily=use.groupby('day')[['gross','net',*REFS]].mean()
    if len(daily)<2:
        return dict(n=len(use),days=len(daily),signals=len(e),p=1.,screen=False)
    res=dict(signals=len(e),n=len(use),days=len(daily),no_fill=int((use.status==1).sum()),
             stuck=int((use.status==2).sum()),gross=daily.gross.mean(),net=daily.net.mean(),
             win=(use.loc[use.status!=1,'net']>0).mean(),annual=daily.groupby(daily.index.year).mean().to_dict('index'))
    res['screen']=bool(len(daily)>=100 and len(use)>=len(e)*.90 and res['net']>0)
    res['p']=0.
    for ref in REFS:
        s=daily[ref]
        stat=boot(s,pd.Series(1.,index=s.index),cal,H)
        group=lambda a: a.groupby(use.day).mean().mean()
        checks=dict(before=s[s.index.year<2017].mean(),after=s[s.index.year>=2017].mean(),
                    skip10=s.drop(s.nlargest(10).index).mean(),weighted=use[ref].mean(),
                    explore=group(use[ref].where(use.explore)),validate=group(use[ref].where(~use.explore)),
                    late=group(use[ref+'_late']),double=group(use[ref]+use.stress-use.net),
                    lost=group(use[ref]-(1+use.net)*(use.status==2)))
        res[ref]={**stat,**checks}
        res['p']=max(res['p'],1. if stat['p_boot'] is None else stat['p_boot'])
        res['screen'] &= bool(stat['mean']>=.0025 and (stat['t_hac'] or 0)>=3 and all(v>0 for v in checks.values()))
    return res


def run():
    subprocess.run(['git','ls-files','--error-unmatch',*PATHS],cwd=ROOT,check=True)
    subprocess.run(['git','diff','--exit-code','HEAD','--',*PATHS],cwd=ROOT,check=True)
    tag=subprocess.check_output(['git','log','-1','--format=%H','--',*PATHS],cwd=ROOT,text=True).strip()
    print('frozen',tag,flush=True)
    m=Market()
    ev,audit=price(m,lift_data())
    print('priced',audit,flush=True)
    out={k:evaluate(ev[ev.rule==k],m.days) for k in RULES}
    raw=pd.read_parquet(store.market_dir('cn')/'prices.parquet',columns=['date','code','ref_close','open'],
                        filters=[('date','>=',m.days[0]),('date','<',CUT)])
    ref,op=[raw.pivot(index='date',columns='code',values=k).reindex(
        index=m.days,columns=m.codes).to_numpy(float) for k in ('ref_close','open')]
    for k,p in holm({k:x['p'] for k,x in out.items()}).items():
        a=out[k]
        a.update(holm=p,candidate=bool(a['screen'] and p<=.05))
        a['account']=simulate(m,ev[ev.rule==k],ref,op)
        print(k,a['n'],a.get('net'),a['account']['cagr'],a['candidate'],flush=True)
    return dict(frozen=tag,sha256=sha256(b''.join(p.read_bytes() for p in PATHS)).hexdigest(),
                audit=audit,results=out)


if __name__=='__main__':
    (HERE/'results.json').write_text(json.dumps(run(),indent=2,allow_nan=False,default=float)+'\n')
