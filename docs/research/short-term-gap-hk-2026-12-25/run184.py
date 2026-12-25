"""Frozen comparison, family adjustment, event and calendar audit trails."""
from panel184 import (Market,events,shape,HERE,pd,np,json,RULES,boot)
from account184 import replay

def nearest(ref,y,j):
    dist=(abs(y-ref)/[.02,.02,.10,1]).sum(axis=1)
    return np.lexsort((j,dist))[:5]

def pairs(m,a,blocked):
    rows=[]
    for t,g in a.groupby('t'):
        j=np.flatnonzero(m.pool[t] & ~m.codes.isin(blocked[t]))
        y=m.features(t,j)
        for i,r in g.iterrows():
            ref=m.features(t,[r.j])[0]
            ok=shape(y,r.R)
            yy,jj=y[ok],j[ok]
            ids=nearest(ref,yy,jj)
            rows.append([i,t,r.j,True,*ref])
            rows.extend([i,t,jj[k],False,*yy[k]] for k in ids)
    p=pd.DataFrame(rows,columns=['key','t','j','signal','gap','intra','ret20','logadv'])
    p['code']=m.codes[p.j]
    for delay in (0,1):
        t=p.t.to_numpy()+delay
        j=p.j.to_numpy()
        gross,net,stress,status=m.legs(t,j,t+11)
        assert np.isfinite([gross,net,stress]).all() and (status!=3).all()
        for label,val in zip(['gross','net','stress','status'],[gross,net,stress,status]):
            p[label+str(delay)]=val
        p['zero'+str(delay)]=np.where(status==2,-1,net)
        p['gross_zero'+str(delay)]=np.where(status==2,-1,gross)
    p['open_raw']=m.raw_o[p.t+1,p.j]
    q=p[p.signal].set_index('key').drop(columns=['t','j','code','signal'])
    b=p[~p.signal].groupby('key')
    v=a.join(q).join(b[q.columns].mean().add_prefix('ctrl_'))
    v['n']=b.size().reindex(v.index,fill_value=0)
    for k,name,ctrl in [('main','net0','gross0'),('delay','net1','gross1'),('double','stress0','gross0'),
                        ('zero','zero0','gross_zero0'),('both','net0','net0')]:
        v[k]=v[name]-v['ctrl_'+ctrl]
    return v,p

def mean(x):
    return None if not len(x) else float(x.mean())

def summary(g,cal):
    v=g[g.n>0]
    cols=['net0','gross0','net1','stress0','ctrl_gross0','ctrl_net0','main','double','zero','delay','both',
          'gap','intra','ret20','logadv','ctrl_gap','ctrl_intra','ctrl_ret20','ctrl_logadv']
    z=v.groupby('day')[cols].mean()
    full=g.groupby('day')[['gross0','net0','net1','stress0','zero0']].mean()
    out=dict(n=len(g),days=len(full),matched=len(v),matched_days=len(z),full=full.mean().to_dict(),
             placed=g.status0.value_counts().to_dict(),years=full.net0.groupby(full.index.year).mean().to_dict())
    if not len(z):return out | dict(p=1.,basic=False)
    y=z.main
    stat=boot(y,pd.Series(1.,index=y.index),cal,10)
    pre,post=y[y.index.year<2017],y[y.index.year>=2017]
    drop=mean(y.drop(y.nlargest(10).index))
    out.update(avg=z.mean().to_dict(),pre=mean(pre),post=mean(post),n_pre=len(pre),n_post=len(post),
               yearly=y.groupby(y.index.year).mean().to_dict(),no_top10=drop,p=stat['p_boot'] or 1.,
               t=stat['t_hac'],win=mean(y>0),event_mean=v.net0.mean())
    out['basic']=bool(len(y)>=100 and len(pre)>=25 and len(post)>=25 and min(pre.mean(),post.mean(),z.net0.mean(),
                    drop,z.delay.mean(),z.double.mean(),z.zero.mean())>0 and (stat['t_hac'] or 0)>=2.5)
    return out

def holm(results):
    high=0
    for i,k in enumerate(sorted(results,key=lambda k:results[k]['p'])):
        z=results[k]
        high=max(high,min(1,z['p']*(len(results)-i)))
        z['holm']=high
        z['watch']=bool(z['basic'] and high<=.05)

def main():
    m=Market()
    a,b,c=events(m)
    a.to_csv(HERE/'signals.csv',index=False)
    v,p=pairs(m,a,b)
    print(c,flush=True)
    v.to_csv(HERE/'events.csv',index=False)
    write=lambda f,name:f.to_csv(HERE/(name+'.csv.gz'),index=False,compression={'method':'gzip','mtime':0})
    write(p,'pairs')
    tests,accounts,trades,curves={},{},{},{}
    for k in RULES:
        g=v[v[k]]
        tests[k]=summary(g,m.days)
        ctrl=p[(~p.signal)&p.key.isin(g.index)]
        tests[k]['control_status']=ctrl.status0.value_counts().to_dict()
        for sl in (1,2):
            key=k+str(sl)
            acct,curve,orders=replay(m,g,sl)
            accounts[key]=acct
            trades[key]=orders
            curves[key]=curve
    holm(tests)
    write(pd.concat(trades,names=['run','order']).reset_index(),'orders')
    write(pd.concat(curves,names=['run','date']).reset_index(),'curves')
    x=pd.concat({k:v[v[k]].groupby('day').net0.mean() for k in 'SW'},axis=1).dropna()
    cmp=dict(n=len(x),S=mean(x.S),W=mean(x.W),diff=mean(x.S-x.W))
    out=dict(counts=c,results=tests,accounts=accounts,S_vs_W=cmp,start='2010-01-01',last=str(m.days[-1].date()))
    (HERE/'results.json').write_text(json.dumps(out,indent=2,allow_nan=False,default=float)+'\n')
    for k,z in tests.items():
        print(k,z['n'],z['days'],z['matched_days'],z['full']['net0'],z['avg']['main'],z['t'],z['holm'],
              accounts[k+'1']['cagr'],accounts[k+'1']['dd'],z['watch'])
    print(cmp)
if __name__=='__main__':main()
