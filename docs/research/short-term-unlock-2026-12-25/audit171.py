"""Post-hoc robustness only. Compare two IPO groups with recent listings and reprice account execution."""
import json
import numpy as np
import pandas as pd
from l171 import HERE, END, CUT, H, store, Market, lift_data, boot, simulate, TYPES


def neighbors(age,cap,mom,board,other,j):
    # Same board type, same date, age within half a year. Distance is independent of outcomes.
    valid=other & (board==board[j]) & (np.abs(age-age[j])<=183) & np.isfinite(mom)
    dist=((age-age[j])/183)**2+(np.log(cap/cap[j])/np.log(2))**2+((mom-mom[j])/.10)**2
    ids=np.flatnonzero(valid)
    if len(ids)<5 or not np.isfinite(dist[j]):
        return np.array([],int)
    return ids[np.argsort(dist[ids],kind='stable')[:5]]


def age_check(m,f):
    listed=pd.read_parquet(store.market_dir('cn')/'securities.parquet',columns=['code','list_date'],
                           filters=[('list_date','<=',END)])
    assert listed.code.is_unique
    days=pd.to_datetime(listed.set_index('code').list_date.reindex(m.codes)).to_numpy()
    board=np.select([m.codes.str.startswith(('30',)),m.codes.str.startswith(('68',)),
                     m.codes.str.startswith(('8','4','92'))],[1,2,3],default=0)
    records=[]
    for date,g in f.groupby('free_date'):
        sub=g.loc[(g.free_shares>0)&g.free_type.isin([TYPES[1],TYPES[3]])]
        if sub.empty:
            continue
        t=m.days.get_loc(date)
        stocks=np.flatnonzero(m.pool[t])
        j=m.codes.get_indexer(sub.code)
        keep=(j>=0)&m.pool[t,j]
        if not keep.any():
            continue
        other=~m.codes[stocks].isin(g.code)
        age=(date.to_datetime64()-days[stocks])/np.timedelta64(1,'D')
        mom=m.c[t,stocks]/m.c[t-20,stocks]-1
        gross,net,_,status=m.legs(t,stocks,t+1+H)
        for k,kind in zip(np.searchsorted(stocks,j[keep]),sub.free_type.to_numpy()[keep]):
            ids=neighbors(age,m.cap[t,stocks],mom,board[stocks],other,k)
            stats=dict(day=date,t=t,j=stocks[k],rule='U2' if kind==TYPES[1] else 'U4',
                       age=age[k],net=net[k],status=status[k])
            if len(ids):
                assert (other[ids]).all() and k not in ids
                stats.update(ex=net[k]-gross[ids].mean(),equal_fee=net[k]-net[ids].mean(),
                             peer_age=age[ids].mean(),age_gap=np.abs(age[ids]-age[k]).mean())
            records.append(stats)
    return pd.DataFrame(records)


def audit():
    m=Market()
    x=age_check(m,lift_data())
    raw=pd.read_parquet(store.market_dir('cn')/'prices.parquet',columns=['date','code','ref_close','open'],
                        filters=[('date','>=',m.days[0]),('date','<',CUT)])
    ref,op=[raw.pivot(index='date',columns='code',values=k).reindex(
        index=m.days,columns=m.codes).to_numpy(float) for k in ('ref_close','open')]
    original=json.loads((HERE/'results.json').read_text())['results']
    out={}
    for rule,all_rows in x.groupby('rule'):
        assert len(all_rows)==original[rule]['signals']
        rows=all_rows.dropna(subset=['ex'])
        d=rows.groupby('day')[['ex','equal_fee','net']].mean()
        s=boot(d.ex,pd.Series(1.,index=d.index),m.days,H)
        s.update(n=len(rows),eligible=len(all_rows),age=rows.age.median(),age_gap=rows.age_gap.median(),
                 paid=d.equal_fee.mean(),net=d.net.mean(),before=d.ex[d.index.year<2017].mean(),
                 after=d.ex[d.index.year>=2017].mean())
        accounts={}
        for delay,slip in [(0,1),(1,1),(0,2),(1,2)]:
            a=simulate(m,all_rows,ref,op,delay,slip)
            if (delay,slip)==(0,1):
                assert abs(a['nav']-original[rule]['account']['nav'])<.01
            accounts[f'delay{delay}_slip{slip}']=a
        out[rule]=dict(matches=s,accounts=accounts)
        print(rule,s,flush=True)
    (HERE/'audit.json').write_text(json.dumps(out,indent=2,allow_nan=False,default=float)+'\n')


if __name__=='__main__':
    audit()
