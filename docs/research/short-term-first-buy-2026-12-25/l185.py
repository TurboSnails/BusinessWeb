"""L-185. A-share first buybacks. No plan-completion fields or lockbox inputs."""
import sys,json,gzip,hashlib
from collections import Counter
from pathlib import Path
import numpy as np
import pandas as pd
import pyarrow as pa
pa.set_cpu_count(3)
pa.set_io_thread_count(2)
from parse185 import HERE,records,included,chosen
BASE=HERE.parent/'short-term-unlock-2026-12-25'
VOL=HERE.parent/'short-term-volume-2026-12-25'
sys.path[:0]=[str(BASE),str(VOL)]
from l171 import Market,store,CUT,ROOT,holm,H,boot,guard,REFS,benchmark,EARLIER,OLD
from l173 import patterns,raw_tape
from account import fee,lots,simulate
RULES='ADUQV'

def load(m):
    blocks=json.loads(gzip.decompress((HERE/'titles.json.gz').read_bytes()))
    assert [b['year'] for b in blocks]==list(range(2019,2024))
    z=pd.DataFrame(records().values())
    z['date']=pd.to_datetime(z.date)
    assert z.date.min()>=pd.Timestamp('2019-01-01') and z.date.max()<=pd.Timestamp('2023-08-11')<CUT
    z['t']=m.days.searchsorted(z.date,side='right')-1
    z['j']=m.codes.get_indexer(z.code)
    stats=dict(counts=[dict(year=b['year'],total=len(b['rows']),unique=len({r['id'] for r in b['rows']}),
                   filtered=sum(map(included,b['rows']))) for b in blocks],
               accepted=len(z),absent=int((z.j<0).sum()))
    z=z[z.j>=0].sort_values(['date','id']).drop_duplicates(['t','j'])
    stats['distinct']=len(z)
    z['day']=m.days[z.t]
    z['buy']=m.days[z.t+1]
    z['weekend']=z.date>z.day
    assert (z.buy>z.date).all() and (z.day<=z.date).all() and z.t.max()+H+22<=m.last
    return z.reset_index(drop=True),stats

def matrix(m,cols):
    r=pd.read_parquet(store.market_dir('cn')/'prices.parquet',columns=['date','code']+cols,
                      filters=[('date','>=',pd.Timestamp('2018-01-01')),('date','<',CUT)],use_threads=False)
    i,j=m.days.get_indexer(r.date),m.codes.get_indexer(r.code)
    assert i.min()>=0 and j.min()>=0 and CUT<=pd.Timestamp('2023-11-01')
    for k in cols:
        x=np.full(m.o.shape,np.nan)
        x[i,j]=r[k].to_numpy(float)
        yield x

def pattern(m,vol,sgn,t,j):
    x=patterns(vol[t-10:t+1,j],sgn[t-10:t+1,j],m.c[t-59:t+1,j])[0]
    return x[0],x[2]

def price(m,z,vol,sgn):
    frames=[]
    for t,g in z.groupby('t'):
        ids=np.flatnonzero(m.pool[t]&np.isfinite(vol[t])&np.isfinite(vol[t-1])&(m.c[t-1]>0))
        x=g[g.j.isin(ids)].copy()
        if x.empty:continue
        j=x.j.to_numpy()
        local=np.searchsorted(ids,j)
        other=~np.isin(ids,g.j)
        r=m.c[t,ids]/m.c[t-1,ids]-1
        v=m.amt[t,ids]/m.adv[t,ids]
        q=lambda a:np.argsort(np.argsort(a,kind='stable'),kind='stable')*5//len(a)
        labels=[m.group[t,ids],m.ind[t,ids],5*q(r)+q(v)]
        x['A']=True
        x['relative']=r[local]-r.mean()
        x['amount_ratio']=v[local]
        x['ret20']=m.c[t,j]/m.c[t-20,j]-1
        x['D']=x.ret20<=-.10
        x['U']=(x.relative>0)&(x.amount_ratio>=1.5)
        x['Q']=(x.relative<=0)&(x.amount_ratio<=1)
        x['P0'],x['V']=pattern(m,vol,sgn,t,j)
        x['split']=m.explore[j]
        for delay in [0,1]:
            k=t+delay
            gross,net,stress,status=m.legs(k,ids,k+1+H)
            assert np.isfinite(gross+net+stress).all() and (status!=3).all()
            if not delay:
                for field,y in zip(['gross','net','stress','status'],[gross,net,stress,status]):
                    x[field]=y[local]
            else:x['late_net']=net[local]
            for name,label in zip(REFS,labels):
                control=benchmark(label,other,gross)
                if not delay:
                    x[name]=(net-control)[local]
                    x[name+'_both']=(net-benchmark(label,other,net))[local]
                    x[name+'_double']=(stress-control)[local]
                    x[name+'_zero']=(np.where(status==2,-1,net)-benchmark(label,other,np.where(status==2,-1,gross)))[local]
                else:x[name+'_late']=(net-control)[local]
        frames.append(x)
    return pd.concat(frames,ignore_index=True)

def avg(x):
    return float(x.mean()) if len(x) else None

def evaluate(m,e):
    use=e.dropna(subset=REFS)
    daily=use.groupby('day').mean(numeric_only=True)
    full=e.groupby('day').net.mean()
    out=dict(n=len(e),days=len(full),net_full=avg(full),matched=len(use),dates=len(daily),p=1.,screen=False,
             statuses=e.status.value_counts().to_dict(),weekend=int(e.weekend.sum()),codes=e.code.nunique())
    if len(daily)<2:return out
    out.update(gross=avg(daily.gross),net=avg(daily.net),late=avg(daily.late_net),win=avg(use[use.status!=1].net>0),
               by_year=daily.groupby(daily.index.year)[['net',*REFS]].mean().to_dict('index'),p=0.,
               screen=bool(len(daily)>=100 and len(use)>=.9*len(e) and out.get('net_full') is not None and daily.net.mean()>0))
    for ref in REFS:
        y=daily[ref]
        q=boot(y,pd.Series(1.,index=y.index),m.days,H)
        checks=dict(pre=avg(y[y.index.year<2021]),post=avg(y[y.index.year>=2021]),
            explore=avg(use[use.split].groupby('day')[ref].mean()),validate=avg(use[~use.split].groupby('day')[ref].mean()),
            drop10=avg(y.drop(y.nlargest(10).index)),**{k:avg(daily[ref+'_'+k]) for k in ('late','double','zero')})
        out[ref]={**q,**checks,'both':avg(daily[ref+'_both'])}
        out['p']=max(out['p'],q['p_boot'] or 1.)
        out['screen'] &= bool(q['mean']>=.0025 and (q['t_hac'] or 0)>=3 and all(v is not None and v>0 for v in checks.values()))
    return out

# L-162 account mechanics, with a 2019 start and an order trail.
def account(m, z, ref, op, delay=0, slip=1):
    """Same list, fixed cash budget per order. Delay is a stress test, never a second signal."""
    start = m.days.searchsorted("2019-01-01")
    orders = {}
    for t, x in z.groupby("t"):
        j = x.j.to_numpy()
        rank = np.lexsort((j, -m.adv[t,j]))
        orders[t+1+delay] = j[rank[:5]]
    cash = nav = 1_000_000.
    portfolio, series, pnl = {}, [], []
    orders_filled=[]
    cnt = Counter()
    for i in range(start, m.last+1):
        picks = orders.get(i, [])
        budget = min(.02*nav, cash/max(len(picks), 1))
        for j in picks:
            cnt["orders"] += 1
            if j in portfolio or not m.buy[i,j]:
                cnt["unfilled"] += 1
                continue
            code = str(m.codes[j])
            ceiling = np.floor(ref[i,j]*1.05*100)/100
            if op[i,j] > ceiling:
                cnt["above_limit"] += 1
                continue
            qty = lots(budget, ceiling, code)
            if not qty:
                cnt["too_small"] += 1
                continue
            value = qty*op[i,j]
            cost = value*(1+slip*m.slip[i,j]) + fee(value,m.rb[i])
            assert cost <= budget and cost <= cash
            cash -= cost
            portfolio[j] = (i+H, value/m.o[i,j], cost)
            cnt["buys"] += 1
        for j, (due, units, cost) in list(portfolio.items()):
            if i < due or m.next_sell[i,j] != i:
                continue
            if i > due:
                cnt["delayed_sells"] += 1
            proceeds = units*m.o[i,j]
            received = proceeds*(1-slip*m.slip[i,j])-fee(proceeds,m.rs[i])
            cash += received
            pnl.append(received-cost)
            entry=due-H
            orders_filled.append(dict(code=m.codes[j],buy=m.days[entry],sell=m.days[i],paid=cost,
                                      pnl=received-cost,raw_open=op[entry,j],budgeted_limit=np.floor(ref[entry,j]*1.05*100)/100))
            del portfolio[j]
        exposure = sum(units*m.close_ff[i,j] for j, (_,units,_) in portfolio.items())
        nav = cash + exposure
        assert nav > 0 and cash >= 0
        series.append((nav, exposure/nav))
    frame = pd.DataFrame(series, index=m.days[start:m.last+1], columns=["nav","exposure"])
    if not portfolio:
        assert abs(cash-1e6-sum(pnl)) < .01
    years = (frame.index[-1]-frame.index[0]).days/365.25
    annual = frame.nav.groupby(frame.index.year).last()
    return pd.DataFrame(orders_filled),frame,dict(counts=dict(cnt), end_positions=len(portfolio), nav=nav, cagr=(nav/1e6)**(1/years)-1,
                maxdd=(frame.nav/frame.nav.cummax()-1).min(), mean_exposure=frame.exposure.mean(),
                peak_exposure=frame.exposure.max(), win=float((np.array(pnl)>0).mean()),
                top10_profit=sum(sorted(pnl)[-10:]), net_profit=nav-1e6,
                by_year=(annual/annual.shift(1, fill_value=1e6)-1).to_dict())

def write(f,name):
    f.to_csv(HERE/(name+'.csv.gz'),index=False,compression={'method':'gzip','mtime':0})

def run():
    m=Market()
    z,stats=load(m)
    vol,sgn=raw_tape(m)
    e=price(m,z,vol,sgn)
    del vol,sgn
    write(e,'events')
    print(stats,len(e),flush=True)
    tests={k:evaluate(m,e[e[k]]) for k in RULES}
    ref,op=matrix(m,['ref_close','open'])
    orders,curves={},{}
    for k,p in holm({k:r['p'] for k,r in tests.items()}).items():
        r=tests[k]
        r.update(holm=p,watch=bool(r['screen'] and p<=.05))
        sample=e[e[k]]
        orders[k],curves[k],r['account']=account(m,sample,ref,op)
        reference=simulate(m,sample,ref,op)
        assert abs(reference['nav']-r['account']['nav'])<1e-6 and reference['counts']==r['account']['counts']
        print(k,r['n'],r['dates'],r['net'],r['style']['mean'],r['industry']['mean'],r['tape']['mean'],p,
              r['account']['cagr'],r['account']['maxdd'],r['watch'],flush=True)
    write(pd.concat(orders,names=['rule','no']).reset_index(),'orders')
    write(pd.concat(curves,names=['rule','date']).reset_index(),'curves')
    out=dict(stats=stats,tests=tests,first='2019-01-02',last=str(m.days[m.last].date()))
    (HERE/'results.json').write_text(json.dumps(out,allow_nan=False,default=float,indent=2)+'\n')
if __name__=='__main__':run()
