"""L-184. Filing times are HK local time. Exchange-only rules never use reported profit."""
import gzip, json, re, sys, html, hashlib
from collections import Counter, defaultdict
from pathlib import Path
import numpy as np
import pandas as pd
import pyarrow as pa
pa.set_cpu_count(2)
pa.set_io_thread_count(2)
HERE=Path(__file__).resolve().parent
ROOT=HERE.parents[2]
OLD=HERE.parent/'short-term-theme-2026-12-23'
sys.path[:0]=[str(ROOT/'research-py'),str(OLD)]
from factorlab import store,guard
from factorlab.backtest import cost_model,slippage_model
from engine import Engine,boot
DATA=store.market_dir('hk')
CUT=min(store.lockbox_start('hk'),pd.Timestamp('2023-10-01'))
START=pd.Timestamp('2010-01-01')
END=pd.Timestamp('2023-08-11')
RULES='GSWR'
EXCLUDE=re.compile(r'subsidiar|associated? compan|controlled|clarif|corrig|correct|supplement|delay|postpone|profit warn|profit alert|board meeting|meeting of the board|amendment|extension of time',re.I)

def read(name,cols,where):
    return pd.read_parquet(DATA/(name+'.parquet'),columns=cols,filters=where,use_threads=False)

def release(days,stamp):
    midnight=stamp.normalize()
    i=int(days.searchsorted(midnight))
    same=i<len(days) and days[i]==midnight
    if not same or stamp.hour<9:return i,False
    return i+1,stamp.hour<16

def notices(days):
    raw=json.loads(gzip.decompress((HERE/'hkex.json.gz').read_bytes()))
    assert len(raw)==42
    blocks=defaultdict(set)
    counts=Counter()
    found=[]
    for b in raw:
        family=b['family']
        counts[family]+=len(b['rows'])
        for time,codes,news,path,title in b['rows']:
            stamp=pd.Timestamp(time)
            t,mid=release(days,stamp)
            if t>=len(days) or days[t]>END:continue
            for code in set(codes):
                blocks[t].add(code)
                if mid:blocks[t-1].add(code)
                if family=='quarter':continue
                counts['candidates']+=1
                if mid:counts['mid']+=1
                elif EXCLUDE.search(html.unescape(title)):counts['title']+=1
                else:found.append([t,code,stamp,stamp.normalize(),family,news,path])
    a=pd.DataFrame(found,columns=['t','code','time','announce_date','report_type','news','path'])
    dup=a.duplicated(['t','code'],keep=False)
    counts['multiple']=int(dup.sum())
    return a[~dup].copy(),blocks,dict(counts)

def surprise(raw):
    f=raw.loc[raw.announce_rule.isin(['declared','declared_late']) & ~raw.code_reused &
              (raw.doc_type=='periodic') & (raw.period_start.dt.day==1) & raw.report_period.dt.is_month_end &
              (raw.announce_date>raw.report_period) & (raw.avail_date>raw.announce_date) &
              (((raw.period_months==6)&(raw.report_type=='interim')) |
               ((raw.period_months==12)&(raw.report_type=='annual'))) &
              raw.currency.notna() & np.isfinite(raw.value)].copy()
    month=lambda s: s.dt.year*12+s.dt.month
    f=f.astype({'period_months':'float64','value':'float64'})
    f['end']=month(f.report_period)
    f=f[f.end-month(f.period_start)+1==f.period_months].copy()
    f=f.sort_values('avail_date').drop_duplicates(['code','currency','end'],keep='first')
    idx=['code','currency','end']
    f=f.set_index(idx,drop=False)
    def lag(key,n):
        z=pd.MultiIndex.from_arrays([f.code,f.currency,f.end-6*n])
        return f[key].reindex(z).to_numpy()
    avail=f.avail_date.to_numpy()
    first=f.period_months.eq(6).to_numpy()
    valid=first | ((lag('period_months',1)==6)&(lag('period_start',1)==f.period_start.to_numpy()))
    f['half']=np.where(valid,f.value.to_numpy()-np.where(first,0,lag('value',1)),np.nan)
    f['known']=np.where(first,avail,np.maximum(avail,lag('avail_date',1)))
    f['delta']=np.where(lag('period_months',2)==f.period_months, f.half-lag('half',2),np.nan)
    f['ready']=np.maximum(f.known.to_numpy(),lag('known',2))
    x=np.array([np.where(lag('ready',q)<=avail,lag('delta',q),np.nan) for q in range(8)])
    sd=pd.DataFrame(x.T).std(axis=1).to_numpy()
    f['score']=np.where((np.isfinite(x).sum(axis=0)>=6)&(sd>0)&np.isfinite(x[0]),x[0]/np.where(sd>0,sd,np.nan),np.nan)
    f=f.reset_index(drop=True)
    return f[~f.duplicated(['code','announce_date','report_type'],keep=False)]

def financial():
    cols=['code','currency','period_months','report_period','period_start','value','announce_rule','code_reused',
          'report_type','announce_date','avail_date','doc_type']
    return surprise(read('fin_pit',cols,[('item','==','net_income_parent'),('avail_date','<',CUT)]))

class Market:
    legs=Engine.legs
    def __init__(self):
        raw=read('prices',['code','date','open','close','open_adj','close_adj','volume','amount'],
                 [('date','>=',pd.Timestamp('2009-01-01')),('date','<',CUT)])
        self.days=pd.DatetimeIndex(raw.date.unique()).sort_values()
        self.codes=pd.Index(raw.code[raw.code.str.startswith('0')].unique()).sort_values()
        self.last=len(self.days)-1
        assert self.days[-1]<CUT and self.days.searchsorted(END,side='right')+31<=self.last
        raw=raw[raw.code.isin(self.codes)&(raw.open>0)&(raw.close>0)&(raw.close_adj>0)&(raw.open_adj>0)&(raw.volume>0)]
        assert not raw.duplicated(['date','code']).any()
        i=self.days.get_indexer(raw.date)
        j=self.codes.get_indexer(raw.code)
        shape=len(self.days),len(self.codes)
        def wide(col):
            a=np.full(shape,np.nan)
            a[i,j]=raw[col].to_numpy(float)
            return a
        self.o,self.c,self.raw_o,close,amount=map(wide,['open_adj','close_adj','open','close','amount'])
        del raw,i,j
        self.buy=np.isfinite(self.o)
        self.next_sell=np.full((shape[0]+1,shape[1]),shape[0],np.int32)
        for t in reversed(range(len(self.days))):
            self.next_sell[t]=np.where(self.buy[t],t,self.next_sell[t+1])
        self.close_ff=pd.DataFrame(self.c).ffill().to_numpy()
        self.adv=pd.DataFrame(amount).rolling(20,min_periods=15).median().shift(1).to_numpy()
        self.slip=slippage_model('hk').rate(self.adv)
        self.rb,self.rs=np.array([cost_model('hk').rates(d) for d in self.days]).T
        self.pool=(close>=2)&(self.adv>=2e7)&(np.cumsum(self.buy,axis=0)>=120)
        for n in (1,20):self.pool[n:] &= self.buy[:-n]

    def features(self,t,j):
        return np.column_stack([self.o[t,j]/self.c[t-1,j]-1,self.c[t,j]/self.o[t,j]-1,
                                self.c[t,j]/self.c[t-20,j]-1,np.log(self.adv[t,j])])

def shape(z,reverse=False):
    gap,intra=z[:,0],z[:,1]
    if reverse:return (gap<=-.02)&((1+gap)*(1+intra)>=1-1e-12)
    return (gap>=.02)&(intra>=0)

def events(m):
    ann,blocks,counts=notices(m.days)
    ann['j']=m.codes.get_indexer(ann.code)
    ann=ann[ann.j>=0].copy()
    counts['in_prices']=len(ann)
    ann=ann[m.pool[ann.t,ann.j]].copy()
    counts['eligible']=len(ann)
    z=m.features(ann.t.to_numpy(),ann.j.to_numpy())
    ann['G'],ann['R']=shape(z),shape(z,True)
    ann=ann[ann.G|ann.R].copy()
    a=ann.merge(financial(),on=['code','announce_date','report_type'],how='left',validate='1:1')
    a['day']=m.days[a.t]
    a['buy']=m.days[a.t+1]
    a['exit']=m.days[a.t+11]
    ok=a.G & (a.avail_date<=a.buy)
    a['S']=ok & (a.score>1)
    a['W']=ok & (a.score<=0)
    counts['G_profit_date']=int((ok & a.value.notna()).sum())
    counts['G_scored']=int((ok & a.score.notna()).sum())
    a=a.sort_values(['day','code']).reset_index(drop=True)
    assert (a.time.to_numpy()<a.day.to_numpy()+np.timedelta64(9,'h')).all() and (a.exit<CUT).all()
    return a,blocks,counts

def select(a):
    picks=[]
    for k in 'SW':
        z=a[a[k]].copy()
        z['hash']=[hashlib.sha256((c+'|'+str(d)[:10]).encode()).hexdigest() for c,d in zip(z.code,z.day)]
        picks.append(z.sort_values('hash').head(5))
    return pd.concat(picks)

if __name__=='__main__':
    market=Market()
    a,_,c=events(market)
    print(c,a[list(RULES)].sum(),flush=True)
    a.to_csv(HERE/'signals.csv',index=False)
    print(select(a)[['code','news','day','currency','value']])
