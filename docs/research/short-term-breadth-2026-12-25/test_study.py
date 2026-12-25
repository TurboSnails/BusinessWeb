import json
import pandas as pd
import numpy as np
import pytest
from study import HERE,read,label,verify_us,hac,compare,digest,CODES,BRANCHES
from replay177 import cashbook
from expiry_l169 import Bar


def test_boundary_and_prior():
    dates=pd.date_range('2020-02-01',periods=4)
    p=pd.DataFrame(dict(r=[0.,-.02,.01,-.02],u=[.5,.6,2/3,.6],
        l=[.4,.3,.1,.3],j=[pd.NaT,dates[0],dates[1],dates[1]],n=[0,1,0,1]),index=dates)
    assert label(p).to_numpy().tolist()==[[0,0,0],[1,1,0],[0,0,1],[-1,-1,0]]
    p.iloc[2,0]=0
    assert label(p).R.iloc[2]==0


def test_early_neutral():
    p,f=verify_us('early')
    assert p.loc['1990-01-23','r']==0
    assert label(p).R.loc['1990-01-23']==0
    assert (label(p).loc[f.index,'R']==-1).sum()==133


def test_hac_full_calendar():
    v=np.arange(80)/100
    x,y=pd.Series(v).where((v*100).round()%4==0),pd.Series(v**2).where((v*100).round()%4==2)
    lag=np.abs(np.subtract.outer(np.arange(len(v)),np.arange(len(v))))
    w=np.maximum(0,1-lag/26)
    u=((x-x.mean())/x.count()).fillna(0)-((y-y.mean())/y.count()).fillna(0)
    assert hac(x,y)['se']==pytest.approx(np.sqrt(u@w@u))


def test_cash_block_and_delay():
    bars=[Bar(10.,10.,10.) for _ in range(15)]
    flags=np.zeros(8,bool)
    flags[[0,5,6,7]]=True
    info,fills,skipped,_=cashbook(bars,flags,1)
    assert list(fills)==[0,6] and skipped==[5,7]
    bars[6].op=None
    info,fills,skipped,_=cashbook(bars,flags,6)
    assert fills[0]['exit']==7 and skipped==[6]
    bars[1].op=11
    info,_,_,_=cashbook(bars,flags,6)
    assert info['blocked']==2  # Limit at bar 1, missing open at bar 6.


def test_split_account():
    flags=np.array([True])
    bars=[Bar(10.,10.,10.) for _ in range(7)]
    bars[2]=Bar(5.,5.,5.,2.)
    bars[3]=Bar(4.,4.,4.,1.,1.)
    bars[6]=Bar(4.,4.,4.)
    a,trades,_,path=cashbook(bars,flags,6)
    assert a['total']==pytest.approx(((8*.9992+2)/10.008-1)/6)
    assert path[-1]==pytest.approx(1+a['total'])


def test_fifteen_rules():
    results=json.loads((HERE/'results.json').read_text())
    assert results['hashes']==digest()
    rules=results['rules']
    assert len(rules)==15
    adj=0
    for i,a in enumerate(sorted(rules.values(),key=lambda a:a['p'])):
        adj=min(1,max(adj,(15-i)*a['p']))
        assert a['holm']==pytest.approx(adj)
        assert a['gap']==pytest.approx(a['net']-a['control'])
        assert a['watch']==(adj<=.05 and a['gap']>=.0025 and a['t']>=3 and
                min(a['n'],a['other'])>=100 and min(a[j] for j in
                ('first','last_half','skip10','double','late','net','all_gap'))>0)


def test_slot_summaries():
    audit=json.loads((HERE/'audit.json').read_text())
    nav=read('nav.csv.gz')
    f=read('states.csv.gz').query("panel=='cn'")
    for code in CODES:
        for k in BRANCHES:
            key=code+'_'+k
            for m in ['1','6']:
                a=audit[key][m]
                assert a['n']+a['blocked']+a['skipped']==(f[k]==1).sum()
                series=nav[key+'_'+m].dropna()
                assert series.iloc[-1]==pytest.approx(1+a['total'])
                assert (series/series.cummax()-1).min()==pytest.approx(a['dd'])
