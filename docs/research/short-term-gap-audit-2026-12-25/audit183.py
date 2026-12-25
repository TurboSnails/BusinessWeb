"""L-183 frozen diagnostics. Do not use the current archive to choose trades."""
from match183 import build
from roster183 import HERE, BASE, Market, CUT, store, H, boot, np, pd, json
from account import lots, fee
from collections import Counter

def replay(m, x):
    raw=pd.read_parquet(store.market_dir('cn')/'prices.parquet',columns=['date','code','open','ref_close','limit_up'],
                        filters=[('date','>=',m.days[0]),('date','<',CUT)])
    lu=raw.loc[raw.limit_up.fillna(False)].groupby('date').code.agg(set).to_dict()
    keys=pd.MultiIndex.from_arrays([m.days[x.t+1],x.code])
    prices=raw.set_index(['date','code']).reindex(keys)
    del raw
    picks={}
    for t,g in x.groupby('t'):
        picks[t+1]=g.index[np.lexsort((g.j,-m.adv[t,g.j]))[:5]]
    cash=nav=1e6
    held,orders,curve={},[],[]
    counts=Counter()
    for i in range(m.days.searchsorted('2010-01-04'),m.last+1):
        ids=picks.get(i,[])
        budget=min(.02*nav,cash/max(1,len(ids)))
        for k in ids:
            r=x.iloc[k]
            j=r.j
            counts['orders']+=1
            if j in held or not m.buy[i,j]:
                counts['unfilled']+=1
                continue
            p=prices.iloc[k]
            limit=np.floor(p.ref_close*1.05*100)/100
            if p.open>limit:
                counts['above_limit']+=1
                continue
            qty=lots(budget,limit,r.code)
            if not qty:
                counts['too_small']+=1
                continue
            counts['buys']+=1
            value=qty*p.open
            cost=value*(1+m.slip[i,j])+fee(value,m.rb[i])
            assert 0<cost<=budget<=cash
            cash-=cost
            held[j]=dict(key=k,code=r.code,day=r.day,buy=r.buy,record=r.record,entry=i,qty=qty,
                         raw_open=p.open,limit=limit,value=value,cost=cost,units=value/m.o[i,j])
        for j,r in list(held.items()):
            due=r['entry']+H
            if due>i or m.next_sell[i,j]!=i:continue
            if due<i:counts['delayed_sells']+=1
            value=r['units']*m.o[i,j]
            received=value*(1-m.slip[i,j])-fee(value,m.rs[i])
            cash+=received
            mark=r['units']*m.o[r['entry']+1,j]
            orders.append(r | dict(sell=str(m.days[i].date()),gross=value-r['value'],first=mark-r['value'],
                                   rest=value-mark,pnl=received-r['cost']))
            del held[j]
        nav=cash+sum(r['units']*m.close_ff[i,j] for j,r in held.items())
        curve.append(nav)
    orders=pd.DataFrame(orders)
    ref=json.loads((BASE/'account.json').read_text())['delay0_slip1']
    assert counts==ref['counts'] and not held
    assert abs(cash-ref['nav'])<1e-6 and abs(orders.pnl.sum()-ref['net_profit'])<1e-6
    assert abs(orders.pnl.nlargest(10).sum()-ref['top10_profit'])<1e-6
    assert abs(min(curve/np.maximum.accumulate(curve)-1)-ref['maxdd'])<1e-9
    orders.to_csv(HERE/'orders.csv',index=False)
    return orders,lu

def features(m,t,j):
    return np.column_stack([m.o[t,j]/m.close_ff[t-1,j]-1,m.c[t,j]/m.o[t,j]-1,
                            m.c[t,j]/m.c[t-20,j]-1,np.log(m.cap[t,j])])

def nearest(origin,others,candidates):
    dist=(np.abs(others-origin)/[.02,.02,.1,1]).sum(axis=1)
    return np.lexsort((candidates,dist))[:5]

def pairs(m,x,lu):
    f=pd.read_parquet(store.market_dir('cn')/'fin_pit.parquet',columns=['code','announce_date'],
                      filters=[('item','==','net_income_parent'),('doc_type','==','periodic'),('avail_date','<',CUT)])
    reports=f.groupby(m.days.searchsorted(f.announce_date)).code.agg(set).to_dict()
    out=[]
    for t,g in x.groupby('t'):
        exclude=reports.get(t,set()) | lu.get(m.days[t],set()) | set(g.code)
        j=np.flatnonzero(m.pool[t] & ~m.codes.isin(exclude))
        y=features(m,t,j)
        ok=(y[:,0]>=.02)&(y[:,1]>=0)&np.isfinite(y).all(axis=1)
        y,j=y[ok],j[ok]
        orig=features(m,t,g.j.to_numpy())
        assert np.isfinite(orig).all() and (orig[:,0]>=.02).all() and (orig[:,1]>=0).all()
        for k,z in zip(g.index,orig):
            ix=nearest(z,y,j)
            for c in [-1,*ix]:
                a=z if c==-1 else y[c]
                out.append([k,t,x.at[k,'j'] if c==-1 else j[c],c==-1,*a])
    u=pd.DataFrame(out,columns=['key','t','j','signal','gap','intra','mom','logcap'])
    u['code']=m.codes[u.j]
    for d in (0,1):
        t=u.t.to_numpy()+d
        legs=m.legs(t,u.j.to_numpy(),t+1+H)
        assert 3 not in legs[-1] and np.isfinite(legs).all()
        for name,vals in zip(['gross','net','stress','status'],legs):u[name+str(d)]=vals
    u.to_csv(HERE/'pairs.csv.gz',index=False,compression={'method':'gzip','mtime':0})
    a=u[u.signal].set_index('key').drop(columns=['code','signal','t','j'])
    b=u[~u.signal].groupby('key')
    v=x.join(a).join(b.mean(numeric_only=True).add_prefix('ctrl_'))
    v['n']=b.size().reindex(v.index,fill_value=0)
    for k in ('net0','stress0','net1','gross0','gap','intra','mom','logcap'):
        v['diff_'+k]=v[k]-v['ctrl_'+k]
    v['vs_gross']=v.net0-v.ctrl_gross0
    v['dated']=v.record.isin(['early','between'])
    v.to_csv(HERE/'events.csv',index=False)
    return v

if __name__=='__main__':
    m=Market()
    x=pd.DataFrame(build()).astype({'t':int,'j':int})
    assert (m.codes[x.j]==x.code).all() and (m.days[x.t]==pd.to_datetime(x.day)).all()
    orders,lu=replay(m,x)
    print('orders',len(orders),flush=True)
    v=pairs(m,x,lu)
    print(v.n.value_counts())
