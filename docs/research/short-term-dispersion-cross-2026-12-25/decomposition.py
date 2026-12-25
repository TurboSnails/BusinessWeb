"""Post-hoc decomposition with all three samples, no changes to pre-specified gates."""
import sys
import json
import numpy as np
import pandas as pd
from l172 import HERE, china, historical, trades
D=HERE.parent/'short-term-dispersion-2026-12-25'
sys.path.insert(0,str(D))
import l170_dispersion as original


def recent():
    close,op,_=original.load()
    r=close.pct_change(fill_method=None)
    return r,op,op*0.


def explain(panel,first,fee,reference):
    r,px,gap=panel
    x=trades(panel,first,1,events_only=False)
    x=x.loc[~x.up].copy()
    x['signal']=r.loc[x.index].mean(axis=1)
    x['net']=(1+x.gross)*(1-fee)/(1+fee)-1
    events=x[x.trigger].copy()
    non=x[~x.trigger]
    assert len(events)==reference['n'] and abs(events.net.mean()-reference['net'])<1e-10
    market=events.A-events.year.map(non.groupby('year').A.mean())
    total=events.net-events.B
    ordinary=events.B-events.year.map(non.groupby('year').A.mean())
    contribution=events.net-events.A-ordinary
    np.testing.assert_allclose(market+contribution,total,atol=1e-12)
    # Hold the actual market loss closer to constant with five closest non-events in that year.
    match=[]
    for day,event in events.iterrows():
        pool=non[non.year==event.year]
        idx=(pool.signal-event.signal).abs().nsmallest(5).index
        assert len(idx)==5
        ctrl=pool.loc[idx]
        match.append((event.net-ctrl.gross.mean(),event.A-ctrl.A.mean(),
                      np.abs(ctrl.signal-event.signal).mean()))
    alt=pd.DataFrame(match,columns=['total','market','abs_gap'],index=events.index)
    return dict(events=len(events),net=events.net.mean(),pool=events.A.mean(),
                ordinary_pool=events.A.mean()-market.mean(),ordinary_weak=events.B.mean(),
                total=total.mean(),timing=market.mean(),selection=contribution.mean(),
                matched_total=alt.total.mean(),matched_timing=alt.market.mean(),
                matched_selection=(alt.total-alt.market).mean(),matched_abs_gap=alt.abs_gap.mean())


if __name__=='__main__':
    old=json.loads((D/'results.json').read_text())['candidates']['nonpositive_weak']['cases']['base']
    new=json.loads((HERE/'results.json').read_text())['results']
    data=dict(recent=explain(recent(),2001,.0005,old),
              early=explain(historical(),1928,.0005,new['us']['nonpositive']['base']),
              china=explain(china(),2020,.001,new['cn']['nonpositive']['base']))
    (HERE/'decomposition.json').write_text(json.dumps(data,indent=2,allow_nan=False)+'\n')
    for k,a in data.items():
        print(k, {key:round(v*10000,2) for key,v in a.items() if key!='events'})
