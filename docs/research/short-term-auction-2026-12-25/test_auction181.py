import hashlib
from datetime import date
from functools import lru_cache
import gzip
import json
import numpy as np
import pandas as pd
import pytest
from study181 import BOND,ROOT,DAYS,MAP,LOC,read,load,infer

STATS=json.loads((ROOT/'results.json').read_text())
TRADES=read('trades')
ATTR=json.loads((ROOT/'attribution.json').read_text())
OLD=json.load(gzip.open(BOND/'trades.json.gz'))['TLT']
SHARED=set()
for r in OLD:
    t=r['main']
    SHARED.update(DAYS[LOC[t['buy']]:LOC[t['sell']]])

def test_snapshots_and_notices():
    for name,h in STATS['inputs'].items():
        assert hashlib.sha256((ROOT.parent/name).read_bytes()).hexdigest()==h
    notices=json.loads((ROOT/'notice_verified.json').read_text())
    assert len(notices)==20 and all(r['date_found'] and r['term_found'] for r in notices)
    assert sum(r['cusip']!=r['announced'] for r in notices)==19
    assert sum(map(len,TRADES.values()))==1531
    assert len(STATS['omitted'])==51

@lru_cache(None)
def metadata():
    a=pd.DataFrame(read('auctions')['rows'])
    a=a[(a.inflation_index_security=='No')&(a.floating_rate=='No')]
    a['term']=a.security_term.map(lambda s:int(s.split('-')[0])+int('Month' in s))
    return a

@lru_cache(None)
def raw(k):
    x=read('IEI') if k=='IEI' else load(k)
    cash=x['div'] if k=='IEI' else load('cash')[k]['div']
    return x['rows'],cash

@pytest.mark.parametrize('term',MAP)
def test_calendar_cash_and_overlap(term):
    k=MAP[term]
    prices,div=raw(k)
    df=metadata()
    all_dates=set(df[df.term==term].auction_date)
    lo='2007-02' if term==5 else '2002-08'
    eligible=df[(df.term==term)&(df.auction_date>=lo)&(df.auction_date<'2026-10')&(df.announcemt_date<df.auction_date)]
    trades=TRADES[str(term)]
    assert [r['day'] for r in trades]==sorted(set(eligible.auction_date))
    stats=STATS['results'][str(term)]
    days=[date.fromisoformat(d) for d in DAYS]
    first=min(prices)
    diffs=[]
    nav=1.
    path=[1.]
    inter=[]
    for r in trades:
        d=r['day']
        i=LOC[d]
        assert max(r['notices'])<d
        valid={DAYS[j] for j in range(max(i-28,0),min(i+29,len(days)-4)) if
            abs(j-i)>=3 and abs((days[j]-days[i]).days)<=28 and days[j].weekday()==days[i].weekday()
            and DAYS[j]>=first and DAYS[j] not in all_dates}
        assert valid and valid==set(o['day'] for o in r['controls'])
        for w in [r]+r['controls']:
            j=LOC[w['day']]
            assert w['eom']==sum(dd in SHARED for dd in DAYS[j:j+3])
            for late in [False,True]:
                t=w['late' if late else 'main']
                pos=j+late
                field=int(not late)
                b,e=DAYS[pos],DAYS[pos+3]
                assert t['buy']==b and t['due']==e
                def live(d):
                    op,cl,h,l,v=prices[d][:5]
                    return v>0 and op>0 and cl>0 and l<=prices[d][field]<=h
                if not live(b):
                    assert not t['filled'] and t['net']==0.
                    continue
                last=pos+3
                while not live(DAYS[last]): last+=1
                assert t['sell']==DAYS[last]
                p=prices[b][field]
                z=prices[t['sell']][field]
                c=sum(div.get(dd,0.) for dd in DAYS[pos+1:last+1])
                assert abs((z-p+c)/p-t['gross'])<1e-12
                assert abs((z-p+c-(z+p)*.0005)/(p*1.0005)-t['net'])<1e-12
        diffs.append(r['main']['net']-sum(t['main']['gross'] for t in r['controls'])/len(valid))
        entry=prices[d][1]
        cash=inside=0.
        path.append(nav/1.0005)
        for j in range(i,i+3):
            y=DAYS[j+1]
            cash+=div.get(y,0.)
            if DAYS[j] in SHARED:
                inside+=(prices[y][1]-prices[DAYS[j]][1]+div.get(y,0.))/entry
            path.append(nav*(prices[y][1]*(.9995 if j==i+2 else 1)+cash)/(1.0005*entry))
        inter.append(inside)
        nav=path[-1]
    assert np.mean(diffs)==pytest.approx(stats['diff'])
    assert np.mean(inter)==pytest.approx(ATTR['auction'][str(term)]['inside'])
    assert nav==pytest.approx(stats['account']['nav'])
    assert min(np.array(path)/np.maximum.accumulate(path))-1==pytest.approx(stats['account']['dd'])

def test_calendar_hac():
    idx=np.array([0,0,1,3,7,11,11,13,14,15])
    months=[str(pd.Period('2003-01',freq='M')+int(i)) for i in idx]
    vals=np.random.default_rng(1).normal(.1,1,len(idx))
    mat=np.maximum(0,1-abs(idx[:,None]-idx[None,:])/7)
    u=vals-vals.mean()
    assert infer(months,vals)['t']==pytest.approx(vals.sum()/np.sqrt(u@mat@u))

def test_hourly():
    rows=[]
    for term,k in MAP.items():
        h=read(k+'_hour')['rows']
        d=raw(k)[0]
        for r in TRADES[str(term)]:
            if not r['regular'] or not r['intraday']:continue
            base=[c['intraday'] for c in r['controls'] if c['intraday']]
            if not base:continue
            day=r['day']
            px=[h[day+' '+t][0] for t in ['09:30','12:30','13:30']]+[d[day][1]]
            v=np.diff(px)/px[:-1]
            np.testing.assert_allclose(v,r['intraday'],atol=1e-13)
            rows.append(v-np.mean(base,axis=0))
    assert len(rows)==STATS['combined_hour']['n']
    np.testing.assert_allclose(np.mean(rows,axis=0),STATS['combined_hour']['diff'],atol=1e-13)

def test_reverse_attribution():
    after=set()
    for tenor in ('2','5','7'):
        for row in TRADES[tenor]:
            end=row['main']['sell']
            after.update(DAYS[LOC[row['day']]:LOC[end]])
    x=ATTR['2009-03']['TLT']
    excluded=[]
    counts=[]
    p,c=raw('TLT')
    for row in OLD:
        if not '2009-03'<=row['month']<'2026-10': continue
        t=row['main']
        start=LOC[t['buy']]
        end=LOC[t['sell']]
        prices=[p[d][1] for d in DAYS[start:end+1]]
        changes=np.diff(prices)+np.array([c.get(d,0.) for d in DAYS[start+1:end+1]])
        mask=np.array([d in after for d in DAYS[start:end]])
        counts.append(mask.sum())
        excluded.append(changes[~mask].sum()/prices[0])
    assert sum(counts)==x['common_days'] and counts.count(3)==x['days_count']['3']
    assert np.mean(excluded)==pytest.approx(x['outside'])
