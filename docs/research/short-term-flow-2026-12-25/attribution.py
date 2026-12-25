"""Post-hoc decomposition of the return on actual incremental buys in the fractional model."""
import json
import numpy as np
from panel import HERE, load
from rotation import KEYS, target_weights, rebalance, inference
from lots import TRACK


def parts(p):
    w=target_weights(p)
    dates=p['open'].index
    start=dates.searchsorted('2020-01-01')
    op=p['open'].fillna(p['close'].ffill()).to_numpy()
    cl=p['close'].ffill().to_numpy()
    gap=p['gap'].to_numpy()
    cash=np.ones((5,len(KEYS)))
    hold=np.zeros((5,len(KEYS),op.shape[1]))
    data=[]
    # Same incremental orders as in the frozen simulation. No re-selection based on actual fills.
    for t in range(start+2,len(dates)-5):
        leg=(t-start-2)%5
        nav=(hold.sum(axis=2)+cash).sum(axis=0)
        before=hold[leg].copy()
        hold[leg],cash[leg],_,_=rebalance(before,cash[leg],w[t-2],gap[t],.001)
        buy=np.maximum(hold[leg]-before,0)/nav[:,None]
        pool=w[t-2,0]*(gap[t]<.095)
        assert pool.sum()>0
        pool/=pool.sum()
        relative=buy-buy.sum(axis=1)[:,None]*pool
        assert np.isfinite(op[t][(buy.sum(axis=0)+pool)>0]).all()
        day=np.nan_to_num(cl[t]/op[t]-1)
        next_open=np.nan_to_num(op[t+1]/op[t]-1)
        block=np.column_stack([buy.sum(axis=1),buy@day,buy@next_open,relative@day,relative@next_open])
        data.append(block)
        hold*=np.nan_to_num(op[t+1]/op[t],nan=1.)
    x=np.stack(data)
    out={}
    for key in TRACK:
        b,day,full,rel_day,rel_full=x[:,KEYS.index(key)].T
        out[key]=dict(orders_days=len(b),annual_buy=b.mean()*252,
            day=day.mean()*252,day_pool=(day-rel_day).mean()*252,
            day_excess=rel_day.mean()*252,day_t=inference(rel_day)['t'],
            overnight=(full-day).mean()*252,overnight_pool=(full-day-rel_full+rel_day).mean()*252,
            overnight_excess=(rel_full-rel_day).mean()*252,overnight_t=inference(rel_full-rel_day)['t'],
            first_day=full.mean()*252,first_excess=rel_full.mean()*252,first_t=inference(rel_full)['t'])
    return out


if __name__=='__main__':
    result=parts(load())
    (HERE/'attribution.json').write_text(json.dumps(result,indent=2,allow_nan=False)+'\n')
