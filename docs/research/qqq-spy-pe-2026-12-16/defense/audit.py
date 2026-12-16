"""Independent verification. Holdings valued directly against frozen daily adjusted closes."""
import csv,datetime,json,math,statistics,zipfile,itertools,re,functools
from pathlib import Path
D=Path(__file__).resolve().parent
def read(name):
    with (D/name).open(encoding='utf-8-sig') as f:return list(csv.DictReader(f))
def prices(name):
    a=json.loads((D/'inputs'/(name+'.json')).read_text())['chart']['result'][0]
    dates=[datetime.datetime.fromtimestamp(x,datetime.timezone.utc).date().isoformat() for x in a['timestamp']]
    assert dates==sorted(set(dates)) and dates[-1]=='2026-11-30'
    return dict(zip(dates,a['indicators']['adjclose'][0]['adjclose'],strict=True)),a['indicators']['quote'][0]['close']
q,close=prices('QQQ')
s,_=prices('SPY')
g,_=prices('GLD')
days=list(q)
assert all(d in s and (d in g or d<'2004-11-18') for d in days)
with zipfile.ZipFile(D/'inputs/ff.zip') as z:
    rf={x[:4]+'-'+x[4:6]:float(x.split(',')[-1])*.01 for x in z.read(z.namelist()[0]).decode('latin-1').splitlines() if re.match(r'^\d{6},',x)}
bil=read('inputs/prices.csv')
rf['2026-11']=float(bil[-1]['bil_adj'])/float(bil[-2]['bil_adj'])-1
end={d[:7]:i for i,d in enumerate(days)}
indices=list(end.values())
start=dict(zip(list(end)[1:],indices[:-1]))
full=(1,0,0,0)
risk={'H':full,'A':(.5,0,0,.5),'B':(.25,0,0,.75),'C':(0,0,0,1),'D':(0,.5,0,.5),'E':(0,0,.5,.5)}
@functools.lru_cache(None)
def below(m,n,adj):
    t=start[m]
    assert t>=n
    x=[q[k] for k in days[t-n:t]] if adj else close[t-n:t]
    return x[-1]<statistics.mean(x)
def trade(nav,pos,w,c):
    if not any(pos):return nav/(1+c)
    # Bisection on post-cost wealth.
    lo,hi=nav*(1-2*c),nav
    for _ in range(41):
        x=(lo+hi)*.5
        if x+c*sum(abs(x*a-b) for a,b in zip(w,pos))>nav:hi=x
        else:lo=x
    return (lo+hi)*.5
def run(code,first='2000-04',last='2026-11',n=200,adj=False,c=.001,fixed=False):
    assert code!='E' or first>='2004-12'
    months=[m for m in start if first<=m<=last]
    targets=[risk[code] if below(m,n,adj) else full for m in months]
    if fixed:targets=[tuple(map(statistics.mean,zip(*targets)))]*len(months)
    pos=[0]*4
    nav=1.
    daily={days[start[first]]:nav}
    monthly=daily.copy()
    net=[]
    trades=[]
    for m,w in zip(months,targets):
        i,j=start[m],end[m]
        pre=nav
        after=trade(nav,pos,w,c)
        trades.append(after/pre)
        d0=days[i]
        for k in range(i+1,j+1):
            d=days[k]
            growth=(q[d]/q[d0],s[d]/s[d0],g[d]/g[d0] if w[2] else 1,(1+rf[m])**((k-i)/(j-i)))
            pos=[after*a*b for a,b in zip(w,growth)]
            nav=sum(pos)
            daily[d]=nav
        monthly[d]=nav
        net.append(nav/pre-1)
    def draw(series):
        peak=maxdd=0
        for dt,x in series.items():
            if x>peak:peak=x;top=dt
            if x/peak-1<maxdd:maxdd=x/peak-1;pair=(top,dt,peak)
        t,b,h=pair
        return maxdd,t,b,next((dt for dt,x in series.items() if dt>b and x>=h),None)
    return dict(cagr=nav**(12/len(months))-1,vol=statistics.stdev(net)*math.sqrt(12),mdd=draw(monthly),ddd=draw(daily),nav=nav,months=months,w=targets,net=net,trades=trades,monthly=monthly)
if __name__=='__main__':
    for first in ['2000-04','2004-12','2013-07']:
        print(first)
        for name in ('HABCD' if first<'2004-12' else 'HABCDE'):
            v=run(name,first)
            print(name,*[round(v[k]*100,3) for k in ('cagr','vol')],v['mdd'],v['ddd'])

def verify():
    paths={}
    count=0
    for row in read('summary.csv'):
        k=row['scheme']
        v=row['variant']
        if not row['CAGR']:
            assert k=='E' and row['start']<'2004-12'
            continue
        x=run('H' if k=='QQQ' else k,row['start'],row['end'],n=250 if v=='sma250' else 200,adj=v=='adjclose_signal',c=.003 if v=='cost_0.3%' else .001,fixed=v=='fixed_avg_w')
        if v=='base' and row['interval']==('common' if k=='E' else 'full'):paths[k]=x
        for col,value in [('CAGR',x['cagr']),('final_nav',x['nav']),('ann_vol',x['vol']),('mdd_month',x['mdd'][0]),('mdd_daily',x['ddd'][0])]:
            assert abs(float(row[col])-value)<5.1e-7,(row,col,value)
        for p,key in [('m','mdd'),('d','ddd')]:
            for part,value in zip(('peak','trough','recovery'),x[key][1:]):
                assert row['mdd_'+p+'_'+part]==(value or '未恢复'),(row,key,part,value)
        count+=1
    for row in read('monthly.csv'):
        m=row['month']
        assert row['trade_date']==days[start[m]] and row['signal_date']==days[start[m]-1] and row['end_date']==days[end[m]]
        assert int(row['risk_off'])==below(m,200,False)
        for k,x in paths.items():
            if m in x['months']:assert abs(float(row['ret_'+k])-x['net'][x['months'].index(m)])<5.1e-7
            else:assert row['ret_'+k]==''
    n=0
    for r in read('segments.csv'):
        if r['episode']=='ALL' or not r['rel_contrib_net']:continue
        x=paths[r['scheme']]
        i,j=[x['months'].index(r[key]) for key in ('first_off','last_off')]
        rel=math.prod(1+v for v in x['net'][i:j+1])*(x['trades']+[1])[j+1]/(q[days[end[r['last_off']]]]/q[days[start[r['first_off']]]])-1
        assert abs(rel-float(r['rel_contrib_net']))<5.1e-7
        n+=1
    for r in read('crisis.csv'):
        if not r['cum_return']:continue
        x=paths[r['scheme']]
        curve=[v for dt,v in x['monthly'].items() if days[start[r['start']]]<=dt<=days[end[r['end']]]]
        assert abs(curve[-1]/curve[0]-1-float(r['cum_return']))<5.1e-7
        assert abs(min(x/max(curve[:i+1])-1 for i,x in enumerate(curve))-float(r['mdd_month']))<5.1e-7
    print('Verified',count,'summary rows,',len(read('monthly.csv')),'months,',n,'event rows and all applicable crisis windows.')
if __name__=='__main__':verify()
