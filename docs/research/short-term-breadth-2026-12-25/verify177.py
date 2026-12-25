"""Recheck counts and aggregate returns via rolling levels, using same eligible Market."""
from cn177 import Market,CUT,store,HERE
import pandas as pd
import numpy as np
import json


def run():
    m=Market()
    saved=pd.read_csv(HERE/'cn.csv.gz',parse_dates=['date'],index_col='date')
    valid=np.zeros_like(m.pool)
    q=pd.read_parquet(store.market_dir('cn')/'prices.parquet',columns=['date','code','volume','is_suspended'],
                      filters=[('date','>=',m.days[0]),('date','<',CUT)])
    active=q[(q.volume>0)&(q.is_suspended==False)]
    valid[m.days.get_indexer(active.date),m.codes.get_indexer(active.code)]=True
    del q,active
    out=np.zeros((len(saved),4))
    ids=m.days.get_indexer(saved.index)
    assert ids.min()>=20 and saved.index.max()<CUT
    for a in range(0,m.c.shape[1],256):
        s=slice(a,a+256)
        px=pd.DataFrame(m.c[:,s]).where(valid[:,s]&(m.c[:,s]>0))
        floor=px.rolling(20,min_periods=20).min().shift(1).to_numpy()[ids]
        ret=px.pct_change(fill_method=None).to_numpy()[ids]
        keep=m.pool[ids,s]&np.isfinite(floor+ret)
        out[:,0]+=keep.sum(axis=1)
        out[:,1]+=(keep&(ret>0)).sum(axis=1)
        out[:,2]+=(keep&(px.to_numpy()[ids]<floor*(1-1e-12))).sum(axis=1)
        out[:,3]+=np.where(keep,ret,0.).sum(axis=1)
    np.testing.assert_array_equal(out[:,:3],saved[['pool','rising','lows']])
    err=float((saved.r-out[:,3]/out[:,0]).abs().max())
    assert err<1e-12
    p=np.cumprod(1+out[:,3]/out[:,0])
    for i in range(20,len(p)):
        j=max(range(i-20,i),key=lambda k:(-p[k],k))
        assert saved.j.iloc[i]==saved.index[j].strftime('%Y-%m-%d')
        assert saved.n.iloc[i]==int(p[i]<p[j]*(1-1e-12))
    d=dict(days=len(saved),stock_days=int(out[:,0].sum()),max_abs_error=err)
    print(d)
    (HERE/'verification.json').write_text(json.dumps(d,indent=2)+'\n')


if __name__=='__main__':
    run()
