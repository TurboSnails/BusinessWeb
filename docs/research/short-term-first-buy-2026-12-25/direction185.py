"""Do actual buyback days show the two user-suggested patterns? Descriptive only."""
from l185 import HERE,Market,load,store,CUT,pd,np,json,boot,H,pattern,raw_tape
from collections import Counter
def details(m):
    raw=json.loads((HERE/'checks.json').read_text())
    p=[]
    for r in raw:
        if 'trade' in r:
            d,q,a,l,h=r['trade']
            p.append(dict(id=r['id'],code=r['code'],trade=pd.Timestamp(d),notice=pd.Timestamp(r['date']),
                          qty=q,amount=a,low=l,high=h,avg=a/q))
    z=pd.DataFrame(p)
    z['b']=m.days.searchsorted(z.notice,side='right')
    z['buy']=m.days[z.b]
    z['i']=m.days.get_indexer(z.trade)
    z['j']=m.codes.get_indexer(z.code)
    cols=['date','code','high','low','open','adj_factor','amount','volume']
    f=pd.read_parquet(store.market_dir('cn')/'prices.parquet',columns=cols,filters=[('date','>=',z.trade.min()),
            ('date','<=',z.buy.max()),('date','<',CUT),('code','in',sorted(set(z.code)))],use_threads=False)
    a=z.merge(f,left_on=['code','trade'],right_on=['code','date'],how='left',suffixes=('','_day'),validate='m:1')
    a=a.merge(f[['code','date','adj_factor','open']],left_on=['code','buy'],right_on=['code','date'],
              how='left',suffixes=('','_buy'),validate='m:1')
    a['ok']=(a.i>=0)&(a.j>=0)&(a.high<=a.high_day+.005)&(a.low>=a.low_day-.005)&(a.qty<=a.volume+1)
    a['filled']=a.ok & m.buy[a.b,a.j]
    a['changed']=~np.isclose(a.adj_factor,a.adj_factor_buy,rtol=1e-7)
    a['premium']=a.open_buy/a.avg-1
    a['share']=a.amount/a.amount_day
    a['lag']=a.b-a.i
    return a

def compare(m,z,vol,sgn):
    rows=[]
    for step in [0,-1]:
        for i,g in z[z.ok].groupby('i'):
            t=int(i)+step
            js=np.flatnonzero(m.pool[t]&np.isfinite(vol[t-10:t+1]).all(axis=0))
            event=np.isin(js,g.j)
            if not event.any():continue
            group=m.group[t,js]
            p0,p2=pattern(m,vol,sgn,t,js)
            for j in np.flatnonzero(event):
                other=(~event)&(group==group[j])
                if other.sum()<5:continue
                rows.append(dict(code=m.codes[js[j]],trade=m.days[i],day=m.days[t],step=step,n=other.sum(),
                                 P0=int(p0[j]),P2=int(p2[j]),ctrl0=p0[other].mean(),ctrl2=p2[other].mean()))
    return pd.DataFrame(rows)

def main():
    m=Market()
    a=details(m)
    bad=a[~a.ok]
    print('review',bad[['id','code','trade','qty','volume','low','high','low_day','high_day']].to_string(index=False),flush=True)
    a.to_csv(HERE/'audit.csv',index=False)
    same=a[a.filled&~a.changed]
    event=pd.read_csv(HERE/'events.csv.gz',dtype={'code':str,'id':str})
    pool=same[same.id.isin(event.id)]
    b=a[a.ok]
    out=dict(total=len(a),ok=len(b),filled=int(a.filled.sum()),changed=int((a.filled&a.changed).sum()),
        lag=b.lag.value_counts().to_dict(),amount=b.amount.median(),share=b.share.median(),
        comparable=len(same),premium=same.premium.median(),mean=same.premium.mean(),higher=int((same.premium>0).sum()),
        above_high=int((same.open_buy>same.high).sum()),pool=len(pool),pool_premium=pool.premium.median())
    vol,sgn=raw_tape(m)
    z=compare(m,a,vol,sgn)
    z.to_csv(HERE/'patterns.csv',index=False)
    for step,g in z.groupby('step'):
        v=g.groupby('day').mean(numeric_only=True)
        row=dict(n=len(g),days=len(v))
        for k in ['0','2']:
            x,y=v['P'+k],v['ctrl'+k]
            q=boot(x-y,pd.Series(1.,index=v.index),m.days,H)
            row['P'+k]=dict(hit=int(g['P'+k].sum()),rate=x.mean(),other=y.mean(),diff=q['mean'],t=q['t_hac'])
        out[str(step)]=row
    (HERE/'direction.json').write_text(json.dumps(out,indent=2,allow_nan=False,default=float)+'\n')
    print(out)
if __name__=='__main__':main()
