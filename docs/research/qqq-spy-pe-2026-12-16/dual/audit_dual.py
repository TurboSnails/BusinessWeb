"""Audit frozen dual-signal run using only Python stdlib and original PE / price snapshots."""
import csv,hashlib,itertools,statistics
from pathlib import Path
from decimal import Decimal
D=Path(__file__).resolve().parent
def read(name):
    with (D/name).open() as f:return list(csv.DictReader(f))
for name,digest in [('pe.csv','70fe2c26adfab4ce2a627beb3e59c723f4b0aa9b31bc32d58e5b508770de8bc2'),('prices.csv','af0d4b1188c8e0b53a8c2397fbec06f3493e565595d40e2273751f435dbcdecc')]:
    assert hashlib.sha256((D.parent/name).read_bytes()).hexdigest()==digest
pe=read('../pe.csv')
px=read('../prices.csv')
s=[Decimal(r['spy']) for r in pe]
g=[Decimal(r['qqq'])-v for r,v in zip(pe,s)]
def month(r):return int(r['date'][:4])*12+int(r['date'][5:7])
def state(v,i):
    k=sum(a<=v[i] for a in v[i-120:i])
    return 'H' if k>=96 else 'L' if k<=24 else 'M'
signals=[]
for i,p in enumerate(px[:-1]):
    assert month(pe[i+129])+1==month(p)==month(px[i+1])-1
    signals.append(state(s,i+129)+state(g,i+129))
def forward(i,h=12,k='spy_adj'):
    return (float(px[i+h][k])/float(px[i][k]))**(12/h)-1
def group(idx):
    returns=[forward(i) for i in idx]
    return len(idx),statistics.mean(returns),sum(x<0 for x in returns)
hot=[i for i in range(229) if signals[i]=='HH']
control=[i for i in range(229) if signals[i] in ('HM','HL')]
print('12m, N / avg / losses',group(hot),group(control))
runs=[]
for status,items in itertools.groupby(range(229),key=lambda i:signals[i]=='HH'):
    if status:
        a=list(items)
        runs.append(a)
        print(pe[129+a[0]]['date'],pe[129+a[-1]]['date'],group(a))
biggest=max(runs,key=len)
print('excluding longest signal run, HH',group([i for i in hot if i not in biggest]))
print('loss windows from', px[next(i for i in hot if forward(i)<0)]['date'],'to',px[max(i for i in hot if forward(i)<0)]['date'])
def portfolio(target,start=0,stop=240):
    equity=bills=0.
    peak=wealth=1.
    dd=0.
    for i in range(start,stop):
        a,b=px[i:i+2]
        w=target(signals[i])
        wealth-=.001*(abs(w*wealth-equity)+abs((1-w)*wealth-bills))
        equity=wealth*w*float(b['spy_adj'])/float(a['spy_adj'])
        bills=wealth*(1-w)*(1+float(b['ff_rf']) if b['ff_rf'] else float(b['bil_adj'])/float(a['bil_adj']))
        wealth=equity+bills
        peak=max(peak,wealth)
        dd=min(dd,wealth/peak-1)
    return wealth**(12/(stop-start))-1,dd
for start,stop in [(0,240),(0,121),(121,240)]:
    avg=1-.5*signals[start:stop].count('HH')/(stop-start)
    for name,fn in [('dual',lambda x:1-.5*(x=='HH')),('spy',lambda x:1-.5*(x[0]=='H')),('gap',lambda x:1-.5*(x[1]=='H')),('hold',lambda x:1.),('fixed',lambda x:avg)]:
        print(start,stop,name,*portfolio(fn,start,stop))
    period='all' if stop-start==240 else 'pre2017' if start==0 else 'from2017'
    for row in read('strategies.csv'):
        if row['scenario']!='main' or row['period']!=period:continue
        fn={'dual':lambda x:1-.5*(x=='HH'),'spy_only':lambda x:1-.5*(x[0]=='H'),'gap_only':lambda x:1-.5*(x[1]=='H'),'buy_hold':lambda x:1.,'static_dual':lambda x:avg}[row['strategy']]
        assert all(abs(float(row[k])-v)<1e-9 for k,v in zip(('cagr','mdd'),portfolio(fn,start,stop)))
for r in read('grid.csv'):
    if r['scenario']!='main' or r['period']!='all':continue
    h=int(r['horizon'])
    code=''.join(dict(low='L',high='H',normal='M')[r[k]] for k in ('spy_state','gap_state'))
    idx=[i for i in range(241-h) if signals[i]==code]
    assert len(idx)==int(r['n'])
    if idx:
        vals=[forward(i,h) for i in idx]
        for k,v in [('spy_ann',statistics.mean(vals)),('spy_loss_freq',sum(x<0 for x in vals)/len(vals)),('qqq_minus_spy_ann',statistics.mean(forward(i,h,'qqq_adj')-forward(i,h) for i in idx))]:
            assert abs(float(r[k])-v)<1e-9
print('Portfolio and grid audit passed')
