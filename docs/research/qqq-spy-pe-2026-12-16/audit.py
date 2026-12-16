"""Independent verification from endpoints, no imports from strategy engine."""
import csv,statistics as st
from pathlib import Path
D=Path(__file__).parent
def read(name):
    with (D/name).open() as f:return list(csv.DictReader(f))
pe=read('pe.csv')
px=read('prices.csv')
q,s=([float(r[k]) for r in pe] for k in ['qqq','spy'])
gap=[x-y for x,y in zip(q,s)]
def pct(v,i,w=120):return sum(x<=v[i] for x in v[i-w:i])/w
def ret(i,h,key='spy_adj'):return 100*((float(px[i+h][key])/float(px[i][key]))**(12/h)-1)
assert len(px)==241
for w,delay in [(120,1),(60,1),(120,3)]:
    valid=range(229)
    high=[i for i in valid if pct(gap,i+130-delay,w)>=.8]
    print('window/lag',w,delay,'first signal',pe[high[0]+130-delay]['date'])
    for condition in [None,True,False]:
        bins=[[ret(i,12) for i in valid if (i in high)==h and (condition is None or (pct(s,i+130-delay,w)>=.8)==condition)] for h in [True,False]]
        print('SPY high?',condition,[(len(b),round(st.mean(b),3),sum(x<0 for x in b)) if b else '-' for b in bins])
    events=[]
    for i in high:
        if not events or i>=events[-1]+12:events.append(i)
    print('12m lockout (entry, return %)',[(px[i]['date'],round(ret(i,12),2)) for i in events])
    print('relative high',st.mean(ret(i,12,'qqq_adj')-ret(i,12) for i in high))
# Rebalance holdings in dollars independently and compare with the exported results.
for label in ('timing','rotation','spy_hold','balanced','static_timing','static_rotation'):
    value=peak=1.
    pos=[0.,0.,0.]
    drawdown=0
    for i,(a,b) in enumerate(zip(px,px[1:])):
        p=pct(gap,129+i)
        sw={'timing':.5 if p>=.8 else 1.,'rotation':1 if p>=.8 else 0 if p<=.2 else .5,
            'spy_hold':1.,'balanced':.5,'static_timing':217/240,'static_rotation':.4}[label]
        qw=0 if 'timing' in label else 1-sw
        weights=[sw,qw,1-sw-qw]
        value-=sum(abs(v-value*w) for w,v in zip(weights,pos))*.001
        rf=1+float(b['ff_rf']) if b['ff_rf'] else float(b['bil_adj'])/float(a['bil_adj'])
        pos=[value*w*f for w,f in zip(weights,[float(b[k])/float(a[k]) for k in ['spy_adj','qqq_adj']]+[rf])]
        value=sum(pos)
        peak=max(peak,value)
        drawdown=min(drawdown,value/peak-1)
    row=next(r for r in read('strategies.csv') if (r['period'],r['signal'],r['strategy'])==('all','gap',label))
    assert abs(value**.05-1-float(row['cagr']))<1e-9 and abs(drawdown-float(row['mdd']))<1e-9
    print(label,'OK')
