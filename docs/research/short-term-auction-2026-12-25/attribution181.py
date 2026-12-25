"""Ex-post overlap accounting. Uses the prior study's saved trades, not fitted calendars."""
import gzip
import json
from collections import Counter
from study181 import MAP,read,BOND,ROOT,prices,DAYS,LOC
import numpy as np

def intervals(t):
    return range(LOC[t['buy']],LOC[t['sell']])

def split(a,trades,mask):
    values=[]
    count=Counter()
    for t in trades:
        assert t['filled']
        base=a.at[t['buy'],'cl']
        contribution=[0.,0.]
        count[sum(i in mask for i in intervals(t))]+=1
        for i in intervals(t):
            pnl=a.at[DAYS[i+1],'cl']-a.at[DAYS[i],'cl']+a.at[DAYS[i+1],'cash']
            contribution[int(i in mask)]+=pnl/base
        fees=t['gross']-t['net']
        assert abs(sum(contribution)-fees-t['net'])<1e-12
        values.append(contribution+[fees,t['net']])
    return dict(n=len(values),common_days=sum(n*v for n,v in count.items()),days_count=dict(sorted(count.items())),
                **dict(zip(['outside','inside','fees','net'],np.mean(values,axis=0))))

def run():
    auctions={int(k):[r['main'] for r in rows] for k,rows in read('trades').items()}
    past=json.load(gzip.open(BOND/'trades.json.gz'))
    months={k:[r['main'] for r in past[k] if r['month']<'2026-10'] for k in ['SHY','IEF','TLT']}
    mask={i for t in months['TLT'] for i in intervals(t)}
    after={i for term in [2,5,7] for t in auctions[term] for i in intervals(t)}
    data={k:prices(k) for k in set(MAP.values())}
    out=dict(auction={term:split(data[MAP[term]],rows,mask) for term,rows in auctions.items()})
    for since in ('2002-08','2009-03'):
        out[since]={k:split(data[k],[t for t in rows if t['buy']>=since],after) for k,rows in months.items()}
    (ROOT/'attribution.json').write_text(json.dumps(out,allow_nan=False,indent=2)+'\n')
    for k in [2,5,7]:print(k,out['auction'][k])
    print(out['2009-03']['TLT'])
if __name__=='__main__':run()
