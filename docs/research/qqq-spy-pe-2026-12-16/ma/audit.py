"""Independent audit against frozen Yahoo and French inputs (stdlib)."""
from pathlib import Path
from datetime import datetime,timezone
import csv,zipfile,json,statistics,math,itertools,re
D=Path(__file__).resolve().parent
def read(file):
    with (D/file).open() as f:return list(csv.DictReader(f))
a=json.loads((D/'spy.json').read_text())['chart']['result'][0]
d=[datetime.fromtimestamp(t,timezone.utc).date().isoformat() for t in a['timestamp']]
close=a['indicators']['quote'][0]['close']
adj=a['indicators']['adjclose'][0]['adjclose']
assert len(d)==len(adj)==len(close)==8517 and d==sorted(set(d)) and min(close)>0 and min(adj)>0
with zipfile.ZipFile(D/'ff.zip') as z:
    raw=z.read(z.namelist()[0]).decode('latin1')
rf={x[:4]+'-'+x[4:6]:float(x.split(',')[-1])/100 for x in raw.splitlines() if re.match(r'^\d{6},',x)}
bil=read('../prices.csv')[-2:]
rf['2026-11']=float(bil[1]['bil_adj'])/float(bil[0]['bil_adj'])-1
ends={s[:7]:i for i,s in enumerate(d)}
e=[v for k,v in ends.items() if k>='1994-02']
months=[d[i][:7] for i in e[1:]]
assert len(months)==393 and e[0]>=250
def weights(n=200,cut=.5,exit_rule=0,px=close):
    result=[]
    armed=False
    streak=0
    for i in e[:-1]:
        # Last price in the slice is the close immediately before the execution day.
        ratio=px[i-1]/statistics.mean(px[i-n:i])
        if ratio<1:
            armed=True
            streak=0
        else:
            streak+=1
            if [True,streak>=2,ratio>=1.01][exit_rule]:armed=False
        result.append(1-cut*armed)
    return result
def rebased(value,equity,debt,w,cost):
    if not equity and not debt:return value/(1+cost)
    side=1 if value*w>equity else -1
    return (value+cost*side*(equity-debt))/(1+cost*side*(2*w-1))
def simulate(w,lo=0,hi=393,cost=.001):
    value=peak=1.
    equity=debt=draw=turn=0.
    net=[]
    for j in range(lo,hi):
        base=rebased(value,equity,debt,w[j],cost)
        if j!=lo:turn+=(abs(base*w[j]-equity)+abs(base*(1-w[j])-debt))/value
        equity=base*w[j]*adj[e[j+1]]/adj[e[j]]
        debt=base*(1-w[j])*(1+rf[months[j]])
        net.append((equity+debt)/value-1)
        value=equity+debt
        peak=max(peak,value)
        draw=min(draw,value/peak-1)
    return value**(12/len(net))-1,draw,statistics.stdev(net)*12**.5,turn*12/len(net),net
W=weights()
hold=[1]*393
fixed=[statistics.mean(W)]*393
if __name__=='__main__':
    for l,h in [(0,393),(0,153),(153,274),(274,393),(153,393)]:
        print(months[l],months[h-1])
        for w in (W,hold,[statistics.mean(W[l:h])]*393,[.8]*393):
            print(round(statistics.mean(w[l:h]),4),[round(x,6) for x in simulate(w,l,h)[:4]])
    prev=read('../triple/monthly.csv')
    assert all(float(r['below_prev'])==(w<1) for r,w in zip(prev,W[153:],strict=True))
    print('240 observations match earlier trend flags')

def intramonth(w):
    """Audit peak-to-trough at daily closes. Interpolate monthly cash return geometrically."""
    peak=wealth=1.
    equity=debt=dd=0.
    top=d[e[0]]
    for i,x in enumerate(w):
        start,end=e[i:i+2]
        base=rebased(wealth,equity,debt,x,.001)
        for k in range(start+1,end+1):
            equity=base*x*adj[k]/adj[start]
            debt=base*(1-x)*(1+rf[months[i]])**((k-start)/(end-start))
            wealth=equity+debt
            if wealth>peak:peak=wealth;top=d[k]
            if wealth/peak-1<dd:dd=wealth/peak-1;pair=top,d[k]
    assert abs(wealth**(12/len(w))-1-simulate(w)[0])<1e-10
    return dd,pair
if __name__=='__main__':
    for x in [W,hold,fixed]:print('daily close estimate',intramonth(x))

def verify():
    spans={'全期':(0,393),'段1':(0,153),'段2':(153,274),'段3':(274,393),'复核前轮':(153,393)}
    observed=read('main_monthly.csv')
    base=simulate(W)[-1]
    for i,r in enumerate(observed):
        assert r['信号日']==d[e[i]-1] and r['成交日']==d[e[i]] and r['收益月']==months[i]
        assert W[i]==float(r['股票权重']) and abs(float(r['策略净收益'])-base[i])<5.1e-7
    def check(row,w,l,h,c=.001):
        ann,dd,vol,turn,r=simulate(w,l,h,c)
        excess=[x-rf[m] for x,m in zip(r,months[l:h])]
        sr=statistics.mean(excess)/statistics.stdev(excess)*12**.5
        for key,v in zip(['CAGR','MDD','波动','年换手','平均仓位','夏普'],[ann,dd,vol,turn,statistics.mean(w[l:h]),sr]):
            assert abs(float(row[key])-v)<5.1e-7,(key,row[key],v,row)
    for r in read('summary.csv'):
        l,h=spans[r['区间']]
        w={'买入持有':hold,'主策略':W,'固定80/20':[.8]*393}.get(r['策略'],[statistics.mean(W[l:h])]*393)
        check(r,w,l,h)
    cache={}
    for r in read('sensitivity.csv'):
        k=r['天数'],r['减仓'],r['恢复'],r['变体']
        if k not in cache:cache[k]=weights(int(k[0]),float(k[1]),'ABC'.index(k[2]),adj if 'adj' in k[3] else close)
        w=cache[k]
        l,h=spans[r['区间']]
        check(r,w,l,h,float(r['成本']))
        a,b=simulate([statistics.mean(w[l:h])]*393,l,h,float(r['成本']))[:2]
        assert abs(a-float(r['同仓CAGR']))<5.1e-7 and abs(b-float(r['同仓MDD']))<5.1e-7
    events=read('main_events.csv')
    for r in events:
        lo,hi=[e.index(d.index(r[k])) for k in ['减仓成交日','恢复成交日']]
        assert W[lo-1]==W[hi]==1 and all(x==.5 for x in W[lo:hi])
        net=math.prod(1+x for x in base[lo:hi+1])/(adj[e[hi+1]]/adj[e[hi]])
        assert abs(net/(adj[e[hi]]/adj[e[lo]])-1-float(r['相对贡献']))<5.1e-7
    print('Checked',len(observed),'months,',len(events),'events,',len(read('summary.csv')),'benchmark rows,',len(read('sensitivity.csv')),'sensitivity rows')
if __name__=='__main__':verify()
