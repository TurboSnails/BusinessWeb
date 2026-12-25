"""Post hoc L-185 attribution. Interest enters NAV only when withdrawable.
Never used for a stock order. Compare both accounts with the same rounding."""
from audit186 import read, get, quote, D, pay, HERE, json
from collections import defaultdict
import csv, gzip

def paths():
    with gzip.open(HERE.parent/'short-term-first-buy-2026-12-25/curves.csv.gz','rt') as f:
        stock=list(csv.DictReader(f))
    rates=get('rates')
    audit=json.loads((HERE/'audit.json').read_text())['overlay']
    flows=read('balances')
    result={}
    for m in 'HS':
        prices=quote(rates['em_'+m+'1'])
        for case,rule in [('all','A'),('volume','V')]:
            key=m+'_'+case
            result[key]={}
            for label in ['fixed','dated','equal_buffer']:
                accrued=defaultdict(lambda: D(0))
                passive=defaultdict(lambda: D(0))
                for r in flows:
                    if r['case']!=key:continue
                    t,d=r['day'],r['withdraw']
                    lot=1000 if label=='dated' and (m=='S' or t>='2022-05-16') else 100000
                    reserve=0 if label=='equal_buffer' else 100
                    def income(cash):
                        return pay((cash-reserve)//lot*lot,prices[t][1],int(r['span']))
                    accrued[d]+=income(D(r['free'])-D(r['buy']))
                    passive[d]+=income(D(1000000))
                a=b=D(0)
                high=base=D(1000000)
                worst=base_worst=D(0)
                ends={}
                for r in stock:
                    if r['rule']!=rule:continue
                    t=r['date']
                    a+=accrued[t]
                    b+=passive[t]
                    nav=D(r['nav'])+a
                    alt=1000000+b
                    high=max(high,nav)
                    base=max(base,alt)
                    worst=min(worst,nav/high-1)
                    base_worst=min(base_worst,alt/base-1)
                    ends[t[:4]]=nav-alt
                assert a==D(str(audit[key][label]['net'])) and b==D(str(audit[key][label]['passive']))
                prev=D(0)
                years={}
                for y,v in ends.items():
                    years[y]=round(float(v-prev),2)
                    prev=v
                result[key][label]=dict(drawdown=float(worst),passive_drawdown=float(base_worst),
                    gap=round(float(prev),2),by_year=years,without_best=round(float(prev)-max(years.values()),2))
    return result

if __name__=='__main__':
    (HERE/'path.json').write_text(json.dumps(paths(),indent=2,allow_nan=False)+'\n')
