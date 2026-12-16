"""Independent review from raw Yahoo snapshots. Python 3 standard library."""
from pathlib import Path
import re,csv,math,itertools,json,statistics,datetime,zoneinfo,functools
D=Path(__file__).resolve().parent
symbols=['SPY','QQQ','IWM','2800.HK','510300.SS','1346.T']
def read(name):
    with (D/name).open(encoding='utf-8-sig') as f:return list(csv.DictReader(f))
@functools.lru_cache(None)
def inputs(symbol,fill=0):
    a=json.loads((D/'inputs'/(symbol+'.json')).read_text())['chart']['result'][0]
    z=zoneinfo.ZoneInfo(a['meta']['exchangeTimezoneName'])
    rows=[]
    for ts,c,v in zip(a['timestamp'],a['indicators']['quote'][0]['close'],a['indicators']['adjclose'][0]['adjclose'],strict=True):
        date=datetime.datetime.fromtimestamp(ts,z).date().isoformat()
        if date>'2026-11-30':continue
        if not c or not v:
            if fill and date=='2025-10-24':c,v=rows[-1][1]*fill,rows[-1][2]*fill
            else:continue
        assert min(c,v)>0 and (not rows or date>rows[-1][0])
        rows.append((date,c,v))
    dates,close,adj=zip(*rows)
    ends=list({x[:7]:i for i,x in enumerate(dates)}.values())
    return dates,close,adj,ends
@functools.lru_cache(None)
def series(symbol,n=200,adjusted=False,fill=0):
    d,c,a,e=inputs(symbol,fill)
    p=a if adjusted else c
    seq={}
    for i,j in zip(e,e[1:]):
        if i<250:continue
        assert d[i-1][:7]==d[i][:7]
        seq[d[j][:7]]=(p[i-1]<statistics.mean(p[i-n:i]),a[j]/a[i],d[i-1],d[i],d[j])
    return seq
def run(symbol,n=200,cut=.5,start='2013-07',end='2026-11',cost=.001,cash=0.,adjusted=False,fixed=None):
    seq=series(symbol,n,adjusted)
    data=[v for k,v in seq.items() if start<=k<=end]
    w=[1-cut*below if fixed is None else fixed for below,*_ in data]
    stock=dd=turn=0.
    debt=1.
    nav=peak=1.
    net=[]
    for x,(_,r,*_) in zip(w,data):
        side=1 if x*nav>stock else -1
        after=(nav+cost*side*(stock-debt))/(1+cost*side*(2*x-1))
        turn+=(abs(x*after-stock)+abs((1-x)*after-debt))/nav
        stock=x*after*r
        debt=(1-x)*after*(1+cash)**(1/12)
        net.append((stock+debt)/nav-1)
        nav=stock+debt
        peak=max(peak,nav)
        dd=min(dd,nav/peak-1)
    return [nav**(12/len(net))-1,dd,statistics.stdev(net)*math.sqrt(12),statistics.mean(w),sum(x<1 for x in w),turn*12/len(net),w,net]
if __name__=='__main__':
    for s in symbols:
        v=run(s)
        print(s,min(series(s)),[tuple(round(x*100,2) for x in r[:2]) for r in [run(s,cut=0),v,run(s,fixed=v[3]),run(s,start='')]],v[4])
        for n in (200,250):
            for adj in (False,True):
                for f in (.9,1.1):
                    a=series(s,n,adj,f)
                    delta=[k for k,v in series(s,n,adj).items() if k>='2013-07' and v[0]!=a[k][0]]
                    if delta:print('missing-day stress',n,adj,f,delta)

def verify():
    summary=read('summary.csv')
    month=read('monthly.csv')
    assert len(summary)==648
    cache={}
    for r in summary:
        s=r['market']
        spec=re.search(r'MA(\d+)_cut(\d+)',r['group'])
        n,cut=(int(spec[1]),int(spec[2])/100) if spec else (200,0.)
        kw=dict(cost=.003 if r['variant']=='cost0.3%' else .001,cash=.02 if r['cash']=='2%' else 0.,adjusted=r['variant']=='adj_signal')
        assert r['start']==(min(series(s)) if r['period']=='FULL' else r['period'][:7])
        m=run(s,n,cut,r['start'],r['end'],**kw)
        if r['group'].startswith('FIX'):m=run(s,n,cut,r['start'],r['end'],fixed=m[3],**kw)
        for k,x in zip(['cagr','mdd','vol','avgpos','red_months','turnover'],m):
            assert abs(float(r[k])-(-x if k=='mdd' else x))<1e-8,(k,x,r)
        if r['variant']=='base':
            cache[r['cash'],r['period'],s,r['group']]=dict(zip([k for k in series(s) if r['start']<=k<=r['end']],zip(m[6],m[7]),strict=True))
    for r in month:
        assert series(r['market'])[r['month']][3]==r['decision_date']
        for k,x in r.items():
            if k.startswith(('ret_','w_')):
                w,y=cache[r['cash'],r['period'],r['market'],k.split('_',1)[1]][r['month']]
                assert abs(float(x)-(w if k.startswith('w_') else y))<1e-8
    for r in read('episodes_main.csv'):
        if '合计' in r['entry_decision']:continue
        s=r['market']
        key=(r['cash'],'2013-07~2026-11',s)
        m=cache[key+('MA200_cut50',)]
        b=cache[key+('BH',)]
        keys=list(m)
        i,j=keys.index(r['first_month']),keys.index(r['last_month'])
        mult=math.prod((1+m[k][1])/(1+b[k][1]) for k in keys[i:j+2])
        assert abs(mult-1-float(r['rel_contrib']))<1e-8
    print('Verified',len(summary),'summaries,',len(month),'monthly records and',len(read('episodes_main.csv'))-12,'episodes')
if __name__=='__main__':verify()
