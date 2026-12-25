"""Post-hoc check. Freeze non-overlapping ten-session blocks, not selected by insider trades."""
from pathlib import Path
import json
from datetime import timedelta
import numpy as np
import pandas as pd
from holders import holder_direction_l173 as src
HERE=Path(__file__).resolve().parent


def aggregate(rows,calendar):
    data=pd.DataFrame(rows,columns=['code','date','shares'])
    data['date']=pd.to_datetime(data.date)
    index=calendar.get_indexer(data.date)
    usable=(index>=0)&(index//10<len(calendar)//10)
    data=data[usable].copy()
    data['date']=calendar[(index[usable]//10)*10+9]
    net=data.groupby(['code','date'],as_index=False).shares.sum()
    return net.loc[net.shares!=0,['code','date']].assign(buy=net.loc[net.shares!=0,'shares']>0)


def match(blocks):
    parts=[]
    for _,group in blocks.groupby(blocks.date.dt.year):
        px=pd.read_parquet(src.PRICES,columns=src.COLUMNS+['close_adj'],
            filters=[('date','>=',group.date.min()-timedelta(days=45)),('date','<=',group.date.max())])
        marked=src.signals(group,px)
        days=pd.DatetimeIndex(px.date.unique()).sort_values()
        t=days.get_indexer(marked.date)
        assert (t>=10).all()
        keys=pd.MultiIndex.from_arrays([np.repeat(marked.code.to_numpy(),11),
              days.take((t[:,None]-np.arange(10,-1,-1)).ravel())])
        bars=px.set_index(['code','date']).reindex(keys)
        r=bars.close_adj.to_numpy().reshape(-1,11)
        up=(bars.close>bars.open).to_numpy().reshape(-1,11)[:,1:].sum(axis=1)
        marked['up']=up
        marked['r']=r[:,-1]/r[:,0]-1
        parts.append(marked)
    return pd.concat(parts,ignore_index=True)


def compare(marked):
    all_rows=marked[marked.valid11].copy()
    base=src.frequencies(all_rows,'P2')
    mixed=all_rows[all_rows.mixed & np.isfinite(all_rows.r)].copy()
    mixed['year']=mixed.date.dt.year
    mixed['bin']=np.searchsorted([-.05,0.,.05],mixed.r,side='right')
    mixed['exchange']=mixed.code.str.startswith('6')
    keys=['year','up','bin','exchange']
    reference=mixed[~mixed.P2].groupby(keys).buy.agg(['mean','size'])
    hits=mixed[mixed.P2].join(reference,on=keys)
    support=hits[hits['size']>=5]
    assert len(support)>0
    return dict(base=base,paired=src.paired(all_rows,'P2'),mixed=src.frequencies(mixed,'P2'),
                matched=dict(n=len(support),of=len(hits),buy=support.buy.mean(),comparison=support['mean'].mean(),
                             diff=(support.buy-support['mean']).mean()))


def main():
    calendar=pd.DatetimeIndex(pd.read_parquet(src.PRICES,columns=['date'],
        filters=[('date','>=',pd.Timestamp(src.START)),('date','<=',pd.Timestamp(src.END))]).date.unique()).sort_values()
    rows=[]
    for ex in ['sse','szse']:
        records,_=src.select_rows(ex,src.source_rows(ex))
        rows.extend(records)
    blocks=aggregate(rows,calendar)
    x=match(blocks)
    result=dict(first=str(calendar[0].date()),last=str(calendar[len(calendar)//10*10-1].date()),
                blocks=len(calendar)//10,unmatched_tail=len(calendar)%10,nonzero=len(x),
                **compare(x))
    (HERE/'span.json').write_text(json.dumps(result,indent=2,allow_nan=False)+'\n')
    print(result)


if __name__=='__main__':
    main()
