"""Why a date average and a funded account can have different signs. No new screens."""
from pathlib import Path
import csv,gzip,statistics as st,json
from collections import Counter
HERE=Path(__file__).resolve().parent

def load(name):
    with gzip.open(HERE/(name+'.csv.gz'),'rt') as f:return list(csv.DictReader(f))

def calculate():
    z=load('events')
    o=load('orders')
    r=json.loads((HERE/'results.json').read_text())
    out={}
    for k,s in r['tests'].items():
        v=[row for row in z if row[k]=='True']
        a=[row for row in o if row['rule']==k]
        by=Counter(row['day'] for row in v)
        day=sum(float(row['net'])/by[row['day']] for row in v)/len(by)
        assert abs(day-s['net'])<1e-12
        single=[float(row['net']) for row in v if by[row['day']]==1]
        multi=[float(row['net']) for row in v if by[row['day']]>1]
        pnl=[float(row['pnl']) for row in a]
        assert abs(sum(pnl)-s['account']['net_profit'])<1e-5
        out[k]=dict(day=day,event=st.mean(single+multi),single=len(single),single_net=st.mean(single),
                    multi=len(multi),multi_net=st.mean(multi),filled=len(a),
                    order_mean=st.mean(float(row['pnl'])/float(row['paid']) for row in a),
                    weighted=sum(pnl)/sum(float(row['paid']) for row in a),no_top10=sum(sorted(pnl)[:-10]))
    return out

if __name__=='__main__':(HERE/'attribution.json').write_text(json.dumps(calculate(),indent=2)+'\n')
