"""L-177 China panel. Use only pre-lockbox stock prices."""
import sys
from pathlib import Path
import json
import gzip
import numpy as np
import pandas as pd

HERE=Path(__file__).resolve().parent
BASE=HERE.parent/'short-term-events-2026-12-25'
SHOCK=HERE.parent/'short-term-shock-etf-2026-12-25'
sys.path[:0]=[str(BASE),str(SHOCK)]
from scan import Market,CUT,store
from shock import RAW,prices,trade,FEE

CODES=['159915','510300','510500']


def breadth(m):
    q=pd.read_parquet(store.market_dir('cn')/'prices.parquet',
      columns=['date','code','volume','is_suspended'],
      filters=[('date','>=',m.days[0]),('date','<',CUT)])
    i,j=m.days.get_indexer(q.date),m.codes.get_indexer(q.code)
    assert min(i.min(),j.min())>=0 and m.days[-1]<pd.Timestamp('2023-11-01')
    live=np.zeros(m.pool.shape,bool)
    live[i,j]=(q.volume>0)&~q.is_suspended.fillna(True).astype(bool)
    live &= np.isfinite(m.c)&(m.c>0)
    del q,i,j
    rows=[]
    for t in np.flatnonzero((m.days>='2010-01-04')&(m.days<='2023-08-15')):
        ids=np.where(m.pool[t]&live[t-20:t+1].all(axis=0))[0]
        assert t>=20 and len(ids)>0
        curr=m.c[t,ids]
        old=m.c[t-20:t,ids]
        ret=curr/old[-1]-1
        rows.append((m.days[t],len(ids),ret.mean(),(ret>0).sum(),(curr<old.min(axis=0)*(1-1e-12)).sum()))
    panel=pd.DataFrame(rows,columns=['date','pool','r','rising','lows']).set_index('date')
    panel['l']=panel.lows/panel.pool
    panel['u']=panel.rising/panel.pool
    panel['p']=(1+panel.r).cumprod()
    idx=panel.index
    p=panel.p.to_numpy()
    prior=np.array([i-1-np.argmin(p[i-20:i][::-1]) for i in range(20,len(idx))])
    panel['j']=pd.Series(idx[prior],index=idx[20:])
    panel['n']=(panel.p<panel.j.map(panel.p)*(1-1e-12)).astype(int)
    return panel


def legs(panel,code,raw,days):
    b=prices(raw,code,days)
    if code=='159915':
        b[days.index('2021-02-09')].op=None
    rows=[]
    dates=panel.loc['2013-04-01':].index.strftime('%F')
    assert days[:len(dates)]==list(dates) and len(dates)+7<=len(days)
    for i,d in enumerate(dates):
        a=trade(b,i+1)
        late=trade(b,i+2)
        rows.append(dict(date=d,net=a['net'],gross=a['gross'],late=late['gross'],late_net=late['net'],
            double=trade(b,i+1,2*FEE)['net'],filled=a['filled'],end=a['end']))
    return pd.DataFrame(rows).set_index('date')


if __name__=='__main__':
    p=breadth(Market())
    p.to_csv(HERE/'cn.csv.gz',compression=dict(method='gzip',mtime=0))
    raw=json.load(gzip.open(RAW))
    days=[z[0] for z in raw['kline']['510300_fqt0'] if '2013-04-01'<=z[0]<='2023-09-28']
    for code in CODES:
        x=legs(p,code,raw,days)
        x.to_csv(HERE/(code+'.csv.gz'),compression=dict(method='gzip',mtime=0))
        print(code,len(x),x.filled.sum())
