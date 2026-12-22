import sys, json, datetime as dt
from pathlib import Path
R=Path('/Users/hassan/AndroidStudioProjects/WebWS/BusinessWeb'); U=R/'docs/research/full-rebacktest-2026-12-22/us'; sys.path.insert(0,str(U))
RAW=Path('/private/tmp/bwrb/us/raw')
import pandas as pd, numpy as np
def wr(name, rows):
    ts=[int(pd.Timestamp(d+' 16:00', tz='America/New_York').timestamp()) for d,_,_ in rows]
    json.dump({'chart':{'result':[{'timestamp':ts,'indicators':{'quote':[{'open':[c for _,c,_ in rows],'close':[c for _,c,_ in rows]}],'adjclose':[{'adjclose':[a for *_,a in rows]}]}}]}},open(RAW/f'y_{name}.json','w'))
wr('GSPC',[(d,c,c) for d,c in json.load(open(R/'data-raw/macro-posture-daily/spx-daily.json'))['rows']])
import gzip
g=json.load(gzip.open(R/'docs/research/rotation-generalize-2026-11-30/inputs.json.gz'))
wr('SP500TR',[(d,c,a) for d,c,a in g['yahoo_idx_SP500TR']])
from common import *
M=Mkt(); t=Macro().run(); w=pd.Series(EXPO[t.tier.astype(int)],t.index)
print('末 6 个月档位', w.tail(6).to_dict(), ' 1973 起月数', len(w)); w.rename('w').to_csv('/private/tmp/bwrb/series/tiers.csv')
sg=refill_signals(M.p); mf=mf_daily(M)
em=json.load(open(R/'docs/research/turbulence-mf-forward-2026-12-06/inputs/etf_month_end.json'))['series']; print(em.keys())
mret={k:pd.Series({pd.Period(d[:7]):v for d,v in em[k]}).pct_change() for k in ('DBMF','KMLM')}
def daily(k):
    f=RAW/f'try_{k}.json'
    try:
        r=json.load(open(f))['chart']['result'][0]; s=pd.Series(r['indicators']['adjclose'][0]['adjclose'],pd.DatetimeIndex([pd.Timestamp(dt.datetime.fromtimestamp(x,NY).date()) for x in r['timestamp']]),dtype=float).dropna(); print(k,'日线',s.index[0],s.index[-1]); return on_calendar(s.pct_change(),M.d).to_numpy()
    except Exception as e:
        print(k,'无日线，改用月末值均摊',repr(e)[:60]); n=pd.Series(1,M.d).groupby(M.m).transform('sum').to_numpy(); x=mret[k].reindex(M.m).to_numpy(); return (1+x)**(1/n)-1
live=(daily('DBMF')+daily('KMLM'))/2; mfl=np.where((M.d>=pd.Timestamp('2021-01-01')),live,mf)
END='2026-11-27'; e=M.end(END)
def save(n,d,s,b=None): pd.DataFrame({'date':d.strftime('%Y-%m-%d'),'strategy':s,'benchmark':s if b is None else b}).to_csv(f'/private/tmp/bwrb/series/{n}.csv',index=False,float_format='%.10g')
def go(n,sm,W,R,rate=.0005,cr=.0005,nth=1):
    ex=np.array([M.day(m+1,nth) for m in sm]); bk=Book(M.d,np.nan_to_num(R),M.c,ex,e,rate,cr); s=bk.run(W); b=np.cumprod(np.r_[1,1+M.eq[bk.a+1:e+1,0]]); save(n,bk.index,s,b); x,y=stats(s,bk.index),stats(b,bk.index); print(f"{n:16} {bk.index[0].date()} {x['cagr']*100:6.2f}/{x['mdd']*100:7.2f}  持有 {y['cagr']*100:6.2f}/{y['mdd']*100:7.2f}  平均权重",np.round(np.asarray(W,float).reshape(len(sm),-1).mean(0),3))
s7=pd.period_range('1973-01','2026-10',freq='M'); sl=pd.period_range('1986-12','2026-10',freq='M'); W=w.reindex(sl).to_numpy(); RL=np.column_stack([M.eq[:,0],mfl]); pair=lambda q:np.column_stack([q,np.minimum(.15,1-q)])
rf=refill_months(sg,sl+1)
go('v22',s7,w.reindex(s7).to_numpy(),M.eq,.001,0,3)
go('R1',s7,np.where(refill_months(sg,s7+1),1.,w.reindex(s7).to_numpy()),M.eq)
go('E1',sl,pair(W),RL); go('R2',sl,pair(np.where(rf,1.,W)),RL)
go('HOLD',sl,np.ones(len(sl)),M.eq); go('CASH',sl,np.zeros(len(sl)),M.eq); go('MF',sl,np.ones(len(sl)),mfl[:,None])
