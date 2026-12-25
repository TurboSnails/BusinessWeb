import gzip
import json
import hashlib
import pandas as pd
import numpy as np
import pytest
from l182 import HERE,FILE,PATHS,source,combine,signal,matched,benchmark,RULES,REFS,store,CUT

def raw(rows):
    return pd.DataFrame(rows,columns='day code price close premium buyer seller volume amount'.split())

def test_net_same_broker_and_weighting():
    z=combine(raw([['2019-01-02','000001',10,10,0,1,1,10,100],
        ['2019-01-02','000001',8,10,-.2,1,0,10,80],
        ['2019-01-02','000001',11,10,.1,0,1,4,44]]))
    assert z.seat[0]==36 and abs(z.premium[0]-(-16+4.4)/224)<1e-12
    assert z.block_price[0]==pytest.approx((1000+640+484)/224)
    assert not z.bad[0]

@pytest.mark.parametrize('filed',[(None,100,10),(1,700,10),(1,100,11)])
def test_drop_entire_group(filed):
    b,a,c=filed
    z=combine(raw([['2019-01-02','000001',10,10,0,1,0,10,100],
        ['2019-01-02','000001',10,c,0,b,1,10,a]]))
    assert z.bad[0]

def test_signals():
    df=pd.DataFrame(dict(seat=[10,10,-15,11,0],premium=[-.05,0.,.01,.1,-.06],
                         adv=[100]*5,repeat=[True]*5))
    x=np.array(signal(df))
    assert x[6].tolist()==[True,False,False,False,False]
    assert x[8].tolist()==[False,True,False,False,False]
    assert x[5].tolist()==[False,False,False,True,False]
    assert np.array_equal(x[7],x[3]) and np.array_equal(x[9],x[3])
    assert x[4].sum()==1 and x[2].sum()==2

def test_no_sparse_matches():
    z=pd.DataFrame(dict(year=2020,tier='deep',up=True,market='SZ',hit=[True]+[False]*5,buy=[True]*2+[False]*4))
    assert matched(z)['difference']==pytest.approx(.8)
    assert matched(z.iloc[:-1])['pairs']==0

def test_non_block_benchmark():
    d=benchmark(np.array([0]*7+[1]*4),np.array([False,False]+[True]*9),np.arange(11))
    np.testing.assert_allclose(d[:7],4)
    assert np.isnan(d[7:]).all()

def test_snapshot():
    a=source()
    assert a.day.max()=='2023-08-15' and a.day.min()=='2010-01-04'
    assert len(a)==235465
    assert set(a.buyer.dropna())|set(a.seller.dropna())=={0,1}

def test_replay():
    x=pd.read_csv(HERE/'events.csv.gz',dtype={'code':str},float_precision='round_trip')
    main=json.loads((HERE/'results.json').read_text())
    assert main['sha256']==hashlib.sha256(b''.join(p.read_bytes() for p in PATHS)).hexdigest()
    assert len(x)==main['audit']['eligible'] and x.day.max()<'2023-11'
    assert not x.duplicated(['day','code']).any()
    assert not x.bad.any() and x.match.all()
    assert not (x.B3&x.B4).any() and not (x.B9&~x.B3).any()
    assert not (x.status==3).any()
    for k in RULES:
        e=x[x[k]]
        a=main['results'][k]
        assert len(e)==a['signals'] and e.gap.count()==a['quote']['n']
        use=e.dropna(subset=REFS)
        w=1/use.day.map(use.day.value_counts())
        assert len(use)==a['n'] and use.day.nunique()==a['days']
        assert np.average(use.net,weights=w)==pytest.approx(a['net'])
        for key in REFS:
            assert np.average(use[key],weights=w)==pytest.approx(a[key]['mean'])
        assert a['account']['nav']-1e6==pytest.approx(a['account']['net_profit'])
        assert a['holm']>=a['p']

def test_cash_accounts_and_intervals():
    main=json.loads((HERE/'results.json').read_text())
    cash=json.loads((HERE/'account.json').read_text())
    for k,a in cash['accounts'].items():
        prior=main['results'][k]['account']
        assert a['filled']==prior['counts']['buys']
        assert a['ranked']==sum(a['missed'].values())+a['filled']
        assert a['gross']-a['slip']-a['tax']==pytest.approx(a['pnl'],abs=.01)
        assert a['paid']*a['weighted']==pytest.approx(prior['net_profit'],abs=.01)
    for k,v in cash['directions'].items():
        assert v['diff']==pytest.approx(main['directions'][k]['difference'])
        assert v['low']<v['diff']<v['high']

def test_report_inputs():
    from tables182 import render
    assert (HERE/'TABLES.md').read_text()==render()
    ev=pd.read_csv(HERE/'events.csv.gz',dtype={'code':str})
    x=ev[ev.day.str.startswith('2022-')]
    a=json.loads((HERE/'replay.json').read_text())
    assert a['stock_days']==len(x)
    assert a['P0']==x.P0.sum() and a['P2']==x.P2.sum()
    assert a['net_buy']==x.B3.sum() and a['net_sell']==x.B4.sum()
