"""Rebuild shock calendar even on sessions with zero qualifying stocks.
Use separate signal logic and pandas groups, shared Market pool and execution.
"""
import json
import pandas as pd
import numpy as np
from pressure import HERE, RULES, Market, CUT, store, digest


def verify():
    m=Market()
    days=m.days[(m.days>='2010-01-04')&(m.days<='2023-08-15')]
    raw=pd.read_csv(HERE/'daily.csv.gz',parse_dates=['day']).set_index(['day','key'])
    assert raw.index.is_unique and json.loads((HERE/'results.json').read_text())['source']==digest()
    calendar=[]
    count=0
    for year in days.year.unique():
        dates=days[days.year==year]
        start=m.days.get_loc(dates[0])-20
        end=m.days.get_loc(dates[-1])+1
        hist=m.days[start:end]
        assert hist[-1]<CUT
        df=pd.read_parquet(store.market_dir('cn')/'prices.parquet',
            columns=['date','code','open','close','low','volume','is_suspended'],
            filters=[('date','>=',hist[0]),('date','<=',hist[-1])])
        live=df[(df.open>0)&(df.close>0)&(df.volume>0)&(df.is_suspended==False)]
        vol=live.pivot(index='date',columns='code',values='volume').reindex(index=hist,columns=m.codes)
        lows=live[(live.low>0)&(live.low<=live.open)&(live.low<=live.close)]
        rat=(lows.set_index(['date','code']).eval('low / close',engine='python')
                .unstack().reindex(index=hist,columns=m.codes))
        ref=vol.shift(1).rolling(20,min_periods=15).median()
        available=(vol.notna()&vol.shift().notna()&rat.notna()&ref.notna()).to_numpy()
        for i,d in enumerate(dates,20):
            t=start+i
            idx=np.where(m.pool[t]&available[i])[0]
            prev=m.c[t-1,idx]
            r=m.c[t,idx]/prev-1
            shock=r.mean()<=-.02+1e-10
            calendar.append(dict(date=d,pool=len(r),change=r.mean(),shock=shock))
            if d in raw.index.get_level_values(0):
                assert (raw.loc[d].panic==shock).all()
            if not shock and year!=2022:
                continue
            g,n,_,_=m.legs(t,idx,t+6)
            q=pd.DataFrame(dict(r=r,op=m.o[t,idx]/prev-1,lo=rat.iloc[i,idx].values*m.c[t,idx]/prev-1,
                ratio=vol.iloc[i,idx].values/ref.iloc[i,idx].values,industry=m.ind[t,idx],
                group=m.group[t,idx],net=n,gross=g))
            for field in ['industry','group']:
                group=q.groupby(field).gross
                num=group.transform('size')-1
                q[field+'_peer']=(group.transform('sum')-q.gross)/num.where(num>=5)
            sector=q.groupby('industry').r
            peers=sector.transform('size')-1
            ir=(sector.transform('sum')-q.r)/peers.where(peers>=10)
            flat=q.r.between(-.0100000001,.0100000001)
            ev=dict(D=flat&(q.lo<=-.0299999999),G=flat&(q.op<=-.0199999999),
                    I=flat&(ir<=-.0199999999),M=flat&shock,F=q.r<=-.0299999999)
            modes=dict(high=q.ratio>=1.4999999999,low=q.ratio<=.7500000001,all=True)
            ok=q.industry_peer.notna()&q.group_peer.notna()
            for k in RULES:
                event,mode=k.split('_')
                sel=ev[event]&modes[mode]
                if not sel.any():
                    assert (d,k) not in raw.index
                    continue
                row=raw.loc[(d,k)]
                hit=q[sel&ok]
                assert row.signals==sel.sum() and row.n==len(hit)
                vals=[q.net.mean(),hit.net.mean(),hit.gross.mean(),
                      (hit.net-hit.group_peer).mean(),(hit.net-hit.industry_peer).mean()]
                normal=q[ok&ev[event]&~modes['high']&~modes['low']]
                vals.append(hit.net.mean()-normal.net.mean() if mode!='all' and len(normal)>=5 else np.nan)
                np.testing.assert_allclose(vals,row[['pool','net','gross','A','B','C']].to_numpy(float),
                                           rtol=0,atol=1e-12,equal_nan=True)
                count+=1
    cal=pd.DataFrame(calendar)
    cal.to_csv(HERE/'market.csv',index=False)
    out=dict(days=len(cal),shock_days=int(cal.shock.sum()),checked=int((cal.shock|(cal.date.dt.year==2022)).sum()),
             daily_rows=count,missing_events=int((~cal.date.isin(raw.index.get_level_values(0))).sum()))
    print(out)
    (HERE/'audit.json').write_text(json.dumps(out,indent=2)+'\n')


if __name__=='__main__':
    verify()
