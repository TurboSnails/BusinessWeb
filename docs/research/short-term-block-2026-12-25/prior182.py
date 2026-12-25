"""Volume and direction timing diagnostics only. No forward returns."""
from l182 import HERE,raw_tape,store,source,patterns,matched,CUT,json,pd,np

def run():
    x=pd.read_csv(HERE/'events.csv.gz',dtype={'code':str},float_precision='round_trip')
    daily=pd.read_parquet(store.market_dir('cn')/'prices.parquet',columns=['date','code','volume','open','close','is_suspended'],
        filters=[('date','>=',pd.Timestamp('2009-11-01')),('date','<=',pd.Timestamp('2023-08-15'))])
    assert daily.date.max()<CUT
    idx=pd.DatetimeIndex(daily.date.unique()).sort_values()
    cols=pd.Index(daily.code.unique()).sort_values()
    i,j=idx.get_indexer(daily.date),cols.get_indexer(daily.code)
    live=(daily.volume>0)&(daily.open>0)&(daily.close>0)&~daily.is_suspended.fillna(True).astype(bool)
    vol=np.full((len(idx),len(cols)),np.nan)
    sign=np.zeros_like(vol,dtype=np.int8)
    vol[i,j]=daily.volume.where(live).to_numpy(float)
    sign[i,j]=np.sign(daily.close-daily.open).where(live,0).to_numpy(np.int8)
    t=idx.get_indexer(pd.to_datetime(x.day))
    j=cols.get_indexer(x.code)
    assert t.min()>11 and j.min()>=0
    block=source().groupby(['day','code']).volume.sum().reindex(pd.MultiIndex.from_frame(x[['day','code']])).to_numpy()
    ratios=block/vol[t,j]
    assert np.isfinite(ratios).all()
    x['market']=np.select([x.code.str.startswith('6'),x.code.str.startswith(('0','3'))],['SH','SZ'],default='other')
    x['tier']=np.select([x.B2,x.B1,x.premium.abs()<=1e-10],['deep','premium','par'],default='mild')
    x['year']=x.day.str[:4]
    x['up']=x.r>0
    x['buy']=x.B3
    out=dict(volume={})
    for market in ['SH','SZ']:
        d=ratios[x.market==market]
        out['volume'][market]=dict(n=len(d),exceeds=int((d>1).sum()),over_110=int((d>1.1).sum()))
    for lag in (0,1):
        ix=t[None,:]+np.arange(-10,1)[:,None]-lag
        # P0 and P2 use only volume and candle sign. No level condition.
        masks,bases=patterns(vol[ix,j],sign[ix,j],np.ones((21,len(x))))
        for k in (0,2):
            if not lag:
                assert (x['P'+str(k)]==masks[k]).all()
                continue
            x['hit']=masks[k]
            group=x[bases[k]&(x.B3|x.B4)&(x.market!='other')]
            out['P'+str(k)]=matched(group[['year','tier','up','market','hit','buy']])
    (HERE/'prior.json').write_text(json.dumps(out,indent=2,allow_nan=False)+'\n')
    print(out)

if __name__=='__main__': run()
