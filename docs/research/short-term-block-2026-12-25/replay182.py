"""Separate scalar check for 2022 on the selected stock-days, from daily raw bars."""
from collections import defaultdict,Counter
import numpy as np
import pandas as pd
from l182 import FILE,HERE,store,json,gzip

def run():
    ev=pd.read_csv(HERE/'events.csv.gz',dtype={'code':str},float_precision='round_trip')
    ev=ev[ev.day.str.startswith('2022-')]
    blocks=defaultdict(list)
    for g in json.load(gzip.open(FILE))['blocks']:
        for day,code,p,c,_,b,s,v,amt in g['rows']:
            if day.startswith('2022-'):
                blocks[day,code].append((p,c,b,s,amt))
    raw=pd.read_parquet(store.market_dir('cn')/'prices.parquet',
        columns=['date','code','open','close','volume','is_suspended'],
        filters=[('date','>=',pd.Timestamp('2021-12-01')),('date','<=',pd.Timestamp('2022-12-31'))])
    days=pd.DatetimeIndex(sorted(raw.date.unique()))
    stocks=np.sort(ev.code.unique())
    prices=raw.set_index(['date','code']).reindex(pd.MultiIndex.from_product([days,stocks]))
    cols=[prices[k].to_numpy().reshape(len(days),-1) for k in ('open','close','volume','is_suspended')]
    pos={k:i for i,k in enumerate(stocks)}
    times={d.strftime('%F'):i for i,d in enumerate(days)}
    counts=Counter()
    for r in ev.itertuples():
        entries=blocks[r.day,r.code]
        assert len(entries)==r.size
        total=sum(t[-1] for t in entries)
        net=sum(v for _,_,b,_,v in entries if b==1)-sum(v for _,_,_,s,v in entries if s==1)
        assert abs(net-r.seat)<.01
        prem=sum(p*v for p,c,b,s,v in entries)/(total*r.close)-1
        assert abs(prem-r.premium)<1e-10
        end=times[r.day]
        j=pos[r.code]
        o,c,v,halt=[x[end-10:end+1,j] for x in cols]
        assert abs(c[-1]-r.close)<=.005
        valid=[o[i]>0 and c[i]>0 and v[i]>0 and not halt[i] for i in range(11)]
        one=all(valid[-3:]) and c[9]<o[9] and c[10]>o[10]
        p0=one and v[8]>v[9] and v[9]<v[10]
        up=[i for i in range(1,11) if c[i]>o[i]]
        dn=[i for i in range(1,11) if c[i]<o[i]]
        two=all(valid) and min(len(up),len(dn))>=3
        p2=two and 3*sum(v[i]>v[i-1] for i in up)>=2*len(up) and 3*sum(v[i]<v[i-1] for i in dn)>=2*len(dn) and 10*sum(v[up])*len(dn)>=13*sum(v[dn])*len(up)
        assert (one,two,p0,p2)==(r.base0,r.base2,r.P0,r.P2)
        counts['stock_days']+=1
        counts['blocks']+=len(entries)
        counts['net_buy']+=int(net>.01)
        counts['net_sell']+=int(net<-.01)
        counts['P0']+=int(p0)
        counts['P2']+=int(p2)
    assert counts['stock_days']>1000
    (HERE/'replay.json').write_text(json.dumps(counts,indent=2)+'\n')
    print(counts)

if __name__=='__main__':run()
