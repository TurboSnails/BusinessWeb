"""Independent check against the frozen valuation states from the prior review."""
import csv,statistics,math
from pathlib import Path
D=Path(__file__).resolve().parent
def rows(p):
    with (D/p).open() as f:return list(csv.DictReader(f))
daily=rows('daily.csv')
dates=[r['date'] for r in daily]
assert len(set(dates))==len(dates)==5512 and dates==sorted(dates)
ends={date[:7]:i for i,date in enumerate(dates)}
m=[r for r in rows('../dual/monthly.csv') if r['period']=='all' and r['scenario']=='main']
assert len(m)==240
def below(r,n=200,late=False,adj=False):
    j=dates.index(r['entry_date'])-1 if late else ends[r['signal_date'][:7]]
    assert dates[j]<r['entry_date']<r['end_date'] and j>=n-1
    values=[float(x['adjclose' if adj else 'close']) for x in daily[j-n+1:j+1]]
    return values[-1]<statistics.mean(values)
def check(target,frame):
    s=b=0
    nav=peak=1
    dd=0
    for w,row in zip(target,frame,strict=True):
        nav-=.001*(abs(nav*w-s)+abs(nav*(1-w)-b))
        s=nav*w*(1+float(row['spy']))
        b=nav*(1-w)*(1+float(row['bill']))
        nav=s+b
        peak=max(peak,nav)
        dd=min(dd,nav/peak-1)
    return nav**(12/len(frame))-1,dd
for n,late,adj in [(200,False,False),(200,True,False),(200,False,True),(150,False,False),(250,False,False)]:
    trend=[below(r,n,late,adj) for r in m]
    dual=[r['dual_high']=='True' for r in m]
    triple=[x and y for x,y in zip(trend,dual)]
    print(n,late,adj,sum(trend),[r['signal_date'] for r,t in zip(m,triple) if t])
    for start,end in [(0,240),(0,121),(121,240)]:
        frame=m[start:end]
        for name,flags in [('trend',trend),('triple',triple),('dual',dual),('hold',[False]*240),('fixed',[statistics.mean(triple[start:end])]*240)]:
            w=[1-.5*x for x in flags[start:end]]
            cagr,dd=check(w,frame)
            if not start and end==240:print(name,round(cagr*100,4),round(dd*100,4))
            keys={(200,False,False):('trend_only','main'),(200,True,False):('s1_trend_prevday','s1_main_prevday'),(200,False,True):('s2_trend_adj','s2_main_adj'),(150,False,False):('s3_trend_sma150','s3_main_sma150'),(250,False,False):('s3_trend_sma250','s3_main_sma250')}
            if name=='fixed' and (late or adj or n!=200):continue
            key=dict(zip(['trend','triple','dual','hold','fixed'],[*keys[n,late,adj],'dual_high_only','buy_hold','static_main']))[name]
            period='from2017' if start else 'all' if end==240 else 'pre2017'
            row=next(x for x in rows('strategies.csv') if x['period']==period and x['strategy']==key)
            assert abs(cagr-float(row['cagr']))<1e-8 and abs(dd-float(row['mdd']))<1e-8
    for t,d,r,orig in zip(trend,dual,rows('monthly.csv'),m,strict=True):
        k='prev' if late else 'adj' if adj else str(n)
        assert t==bool(int(r['below_'+k])) and d==bool(int(r['dual_high']))
        assert all(orig[key]==r[key] for key in ['entry_date','end_date','signal_date'])
print('All 39 performance rows, dates and trend flags verified')
