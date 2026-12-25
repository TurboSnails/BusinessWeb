"""Reconcile per-event averages to an independently tracked cash account. Same Market inputs."""
from collections import Counter,defaultdict
import math
from l182 import Market,matrix,H,HERE,RULES,REFS,np,pd,json

def fees(value,rate):
    return rate*value+max(0.,5.-value*.00025)

def replay(m,ref,op,z,summary):
    picked=z.sort_values(['t','adv','j'],ascending=[True,False,True]).groupby('t').head(5)
    orders=defaultdict(list)
    for r in picked.itertuples():orders[r.t+1].append(r)
    positions={}
    cash=nav=1e6
    counts=Counter()
    entries=[]
    trades=[]
    n=0
    for i in range(min(orders),m.last+1):
        if not positions and i not in orders:continue
        budget=min(nav*.02,cash/max(1,len(orders[i])))
        for r in orders[i]:
            j=r.j
            if j in positions:counts['held']+=1;continue
            if not m.buy[i,j]:counts['untradable']+=1;continue
            ceiling=math.floor(ref[i,j]*1.05*100)/100.
            if op[i,j]>ceiling:counts['expensive']+=1;continue
            qty=100*int(budget/(1.01*ceiling*100))
            if qty<100 or (r.code.startswith(('688','689')) and qty<200):
                counts['small']+=1
                continue
            value=op[i,j]*qty
            slip=value*m.slip[i,j]
            tax=fees(value,m.rb[i])
            paid=value+slip+tax
            assert paid<=budget
            cash-=paid
            positions[j]=(i,value,slip,tax,paid)
            entries.append(r.net)
        for j,(b,value,slip,tax,paid) in list(positions.items()):
            if i<b+H or m.next_sell[i,j]!=i:continue
            sale=value*(m.o[i,j]/m.o[b,j])
            tax+=fees(sale,m.rs[i])
            slip+=sale*m.slip[i,j]
            pnl=sale-value-slip-tax
            cash+=paid+pnl
            trades.append((paid,sale-value,slip,tax,pnl))
            del positions[j]
        nav=cash+sum(v*m.close_ff[i,j]/m.o[b,j] for j,(b,v,*_) in positions.items())
    assert not positions and abs(cash-summary['account']['nav'])<.01
    assert len(trades)==summary['account']['counts']['buys']
    assert len(picked)==sum(counts.values())+len(trades)
    paid,gross,slip,tax,pnl=np.asarray(trades).T
    assert abs(sum(pnl)-cash+1e6)<.01
    return dict(eligible=len(z),ranked=len(picked),filled=len(entries),missed=dict(counts),
        daily_matched=summary['net'],daily=z.groupby('t').net.mean().mean(),each=z.net.mean(),
        orders=picked.net.mean(),original_model=np.mean(entries),realized_mean=np.mean(pnl/paid),
        weighted=sum(pnl)/sum(paid),paid=sum(paid),gross=sum(gross),slip=sum(slip),tax=sum(tax),pnl=sum(pnl))

def direction(z,k,check):
    group=z[z['base'+k]&(z.B3|z.B4)&(z.market!='other')].copy()
    group['hit']=group['P'+k]
    group['slot']=group.groupby(['year','market','tier','up']).ngroup()
    g=group.groupby('slot')
    group['a']=g.hit.transform('sum')
    group['b']=g.hit.transform('size')-group.a
    f=group[(group.b>=5)&(group.a>0)].copy()
    mu=f[~f.hit].groupby('slot').B3.mean()
    y=f.B3.astype(float)-f.slot.map(mu)
    diff=y[f.hit].mean()
    assert abs(diff-check['difference'])<1e-12 and f.hit.sum()==check['pairs']
    u=pd.Series(np.where(f.hit,y-diff,-y*f.a/f.b),index=f.index)/f.hit.sum()
    assert abs(u.sum())<1e-12
    vr=lambda k: (u.groupby(f[k]).sum()**2).sum()
    se=math.sqrt(vr('day')+vr('code')-(u**2).sum())
    return dict(diff=diff,se=se,low=diff-1.96*se,high=diff+1.96*se,days=f.day.nunique(),codes=f.code.nunique())

def run():
    ev=pd.read_csv(HERE/'events.csv.gz',dtype={'code':str},float_precision='round_trip')
    main=json.loads((HERE/'results.json').read_text())
    ev['market']=np.select([ev.code.str.startswith('6'),ev.code.str.startswith(('0','3'))],['SH','SZ'],default='other')
    ev['tier']=np.select([ev.B2,ev.B1,ev.premium.abs()<=1e-10],['deep','premium','par'],default='mild')
    ev['up']=ev.r>0
    ev['year']=ev.day.str[:4]
    dirs={'P'+k:direction(ev,k,main['directions']['P'+k]) for k in ['0','2']}
    print(dirs,flush=True)
    m=Market()
    ref=matrix(m,'ref_close')
    op=matrix(m,'open')
    out={}
    for k in RULES:
        out[k]=replay(m,ref,op,ev[ev[k]],main['results'][k])
        print(k,out[k]['pnl'],flush=True)
    (HERE/'account.json').write_text(json.dumps(dict(directions=dirs,accounts=out),indent=2,allow_nan=False)+'\n')
if __name__=='__main__':run()
