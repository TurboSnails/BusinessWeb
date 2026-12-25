"""Daily portfolio with precommitted dollar budgets, fractional shares, no leverage."""
from panel184 import Counter, np, pd, START

def replay(m,events,slip=1):
    start=m.days.searchsorted(START)
    cash=nav=1e6
    held,orders,log,curve={}, {}, [], []
    for t,g in events.groupby('t'):
        q=g.j.to_numpy()
        orders[t+1]=q[np.lexsort((q,-m.adv[t,q]))[:5]]
    cnt=Counter()
    for i in range(start,m.last+1):
        js=orders.get(i,[])
        budget=min(.02*nav,cash/max(len(js),1))
        for j in js:
            cnt['orders']+=1
            if not m.buy[i,j] or j in held or budget<=0:
                cnt['skip']+=1
                continue
            cnt['filled']+=1
            value=budget/(1+m.rb[i]+slip*m.slip[i,j])
            cash-=budget
            held[j]=(i,budget,value/m.o[i,j])
        for j,(entry,cost,units) in list(held.items()):
            if i<entry+10 or not m.buy[i,j]:continue
            if i>entry+10:cnt['late']+=1
            received=units*m.o[i,j]*(1-m.rs[i]-slip*m.slip[i,j])
            cash+=received
            log.append(dict(code=m.codes[j],day=m.days[entry-1],buy=m.days[entry],sell=m.days[i],
                            raw_open=m.raw_o[entry,j],cost=cost,pnl=received-cost,closed=True))
            del held[j]
        exposure=sum(u*m.close_ff[i,j] for j,(_,_,u) in held.items())
        nav=cash+exposure
        assert cash>=-1e-5 and nav>0
        curve.append([m.days[i],cash,exposure,nav])
    for j,(entry,cost,units) in held.items():
        log.append(dict(code=m.codes[j],day=m.days[entry-1],buy=m.days[entry],sell=None,
                        raw_open=m.raw_o[entry,j],cost=cost,pnl=units*m.close_ff[-1,j]-cost,closed=False))
    years=(m.days[-1]-m.days[start]).days/365.25
    assert abs(sum(r['pnl'] for r in log)+1e6-nav)<1e-5
    z=pd.DataFrame(curve,columns=['day','cash','exposure','nav']).set_index('day')
    annual=z.nav.groupby(z.index.year).last()
    result=dict(counts=dict(cnt),end_positions=len(held),nav=nav,cagr=(nav/1e6)**(1/years)-1,
        dd=(z.nav/z.nav.cummax()-1).min(),avg=(z.exposure/z.nav).mean(),peak=(z.exposure/z.nav).max(),
        years=(annual/annual.shift(1,fill_value=1e6)-1).to_dict(),
        top10=sum(sorted(r['pnl'] for r in log)[-10:]))
    return result,z,pd.DataFrame(log)
