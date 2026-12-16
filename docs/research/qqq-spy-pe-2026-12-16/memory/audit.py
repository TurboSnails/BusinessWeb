"""Verify Claude's outputs from original snapshots, with independent trigger reconstruction."""
import csv,statistics,math,itertools
from pathlib import Path
from decimal import Decimal
D=Path(__file__).resolve().parent
def read(file):
    with (D/file).open() as f:return list(csv.DictReader(f))
pe,px,daily,monthly=map(read,['../pe.csv','../prices.csv','../triple/daily.csv','../triple/monthly.csv'])
assert len(px)==241 and len(monthly)==240
d=[r['date'] for r in daily]
close=[float(r['close']) for r in daily]
ends={v[:7]:i for i,v in enumerate(d)}
s=[Decimal(r['spy']) for r in pe]
g=[Decimal(r['qqq'])-sp for r,sp in zip(pe,s)]
alerts={pe[i]['date'][:7] for i in range(120,len(pe)) if all(sum(x<=v[i] for x in v[i-120:i])>=96 for v in (s,g))}
assert min(alerts)=='2018-01'
def month(date):
    return int(date[:4])*12+int(date[5:7])
def below(j):
    return close[j]<statistics.mean(close[j-199:j+1])
ret=[]
for i,(a,b,m) in enumerate(zip(px[:-1],px[1:],monthly,strict=True)):
    assert month(m['signal_month'])+1==month(a['date'])==month(b['date'])-1
    assert (a['date'],b['date'])==(m['entry_date'],m['end_date'])
    assert (m['signal_month'] in alerts)==bool(int(m['dual_high']))
    assert below(ends[m['signal_month']])==bool(int(m['below_200']))
    assert below(d.index(a['date'])-1)==bool(int(m['below_prev']))
    ret.append((float(b['spy_adj'])/float(a['spy_adj']),1+float(b['ff_rf']) if b['ff_rf'] else float(b['bil_adj'])/float(a['bil_adj'])))
def flags(lag,L):
    # Search backwards for an unconsumed warning at the first qualifying observation.
    t=[below(d.index(a['date'])-1 if lag else ends[m['signal_month']]) for a,m in zip(px[:-1],monthly)]
    if L is None:return t
    out=[False]*len(t)
    first=0
    for i,x in enumerate(t):
        if not x:continue
        if i and out[i-1]:
            out[i]=True
        elif any(monthly[k]['signal_month'] in alerts for k in range(max(first,i+lag-L),i+lag)):
            out[i]=True
        if out[i]:first=i+1
    return out
def portfolio(ws,start=0,end=240):
    s=b=turn=dd=0
    wealth=peak=1
    net=[]
    for i in range(start,end):
        w=ws[i]
        change=abs(wealth*w-s)+abs(wealth*(1-w)-b)
        turn+=change/wealth
        base=wealth-.001*change
        s=base*w*ret[i][0]
        b=base*(1-w)*ret[i][1]
        net.append((s+b)/wealth)
        wealth=s+b
        peak=max(peak,wealth)
        dd=min(dd,wealth/peak-1)
    return wealth**(12/len(net))-1,dd,turn*12/len(net),net
def spans(f):
    for active,items in itertools.groupby(range(len(f)),key=f.__getitem__):
        if active:
            a=list(items)
            yield a[0],a[-1]
if __name__=='__main__':
    for lag in (0,1):
        for L in [3,6,12,None]:
            f=flags(lag,L)
            w=[1-.5*x for x in f]
            c,dd,t,net=portfolio(w)
            print(lag,L,sum(f),round(c*100,4),round(dd*100,4),round(portfolio([statistics.mean(w)]*240)[0]*100,4))
            if L==6:
                for i,j in spans(f):
                    print(monthly[i]['return_month'],monthly[j]['return_month'],round((math.prod(net[i:j+2])/math.prod(r[0] for r in ret[i:j+2])-1)*100,4))

def verify():
    out=read('monthly_out.csv')
    perf=read('summary.csv')
    events=read('events.csv')
    assert len(out)==240 and len(perf)==45
    count=0
    for row in perf:
        start,end={'all':(0,240),'pre2017':(0,121),'from2017':(121,240)}[row['period']]
        name=row['strategy']
        lag=int(name.startswith('s1'))
        L=None if 'trend' in name else 0 if name=='buy_hold' else int(name.split('_L')[1])
        f=flags(lag,L)
        w=[1-.5*x for x in f]
        if 'static' in name:w=[statistics.mean(w[start:end])]*240
        c,dd,t,net=portfolio(w,start,end)
        for k,v in [('cagr',c),('mdd',dd),('traded_per_year',t),('avg_spy',statistics.mean(w[start:end]))]:
            assert abs(float(row[k])-v)<1e-8,(name,k,row[k],v)
        if start or end!=240:continue
        if 'mem' in name:
            for i,m in enumerate(out):
                assert float(m['w_'+name])==w[i] and abs(float(m['net_'+name])+1-net[i])<1e-8
            for (i,j),event in zip(spans(f),[e for e in events if e['strategy']==name],strict=True):
                count+=1
                assert event['cut_trade_date']==monthly[i]['entry_date'] and event['restore_trade_date']==monthly[j]['end_date']
                diff=math.prod(net[i:j+2])/ret[j+1][0]-math.prod(x[0] for x in ret[i:j+1])
                assert abs(float(event['net_contrib'])-diff)<1e-8
    assert count==len(events)
    print('Verified 45 summary rows, 1440 monthly weights and returns,',count,'trade episodes')
if __name__=='__main__':verify()
