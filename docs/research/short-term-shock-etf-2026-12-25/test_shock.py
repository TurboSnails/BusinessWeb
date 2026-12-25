import json
import numpy as np
import pandas as pd
import pytest
from shock import HERE
from shock import FUNDS,trade,account,matched,digest,inference
from expiry_l169 import Bar


def test_split_dividend_not_charged_sale_fee():
    bars=[Bar(10.,10.,10.) for _ in range(7)]
    bars[2]=Bar(5.,5.,5.,2.)
    bars[3]=Bar(4.,4.,4.,1.,1.)
    bars[5]=Bar(4.,4.,4.)
    row=trade(bars,0,.01)
    assert row['gross']==pytest.approx(0)
    assert row['net']==pytest.approx((8*.99+2)/10.1-1)


def test_limits_halt_and_extension():
    bars=[Bar(10.,10.,10.) for _ in range(8)]
    bars[0].op=10.95
    assert not trade(bars,0)['filled']
    bars[0].op=None
    assert trade(bars,0)['net']==0.
    bars[0].op=10.
    bars[5].op=9.05
    bars[6].op=None
    assert trade(bars,0)['end']==7
    with pytest.raises(ValueError):
        trade(bars[:-1],0)


def test_account_occupied_at_sale():
    days=pd.bdate_range('2019-01-01',periods=14).strftime('%Y-%m-%d').tolist()
    bars=[Bar(10.,10.,10.) for _ in days]
    rows=[(i,trade(bars,i)) for i in (0,5,6)]
    a=account(days,rows,len(days)-1)
    assert a['n']==2 and a['skipped']==1
    assert a['nav']==pytest.approx((.9992/1.0008)**2)


def test_match_minimum_and_floor():
    f=pd.DataFrame(dict(shock=[True,True]+[False]*9,change=[-.001,.001]+[-.002]*5+[.002]*4,
                        gross=[.01]*11,net=[.02]*11))
    assert matched(f)==dict(n=1,coverage=.5,diff=.01)


def test_summaries_from_daily():
    f=pd.read_csv(HERE/'daily.csv.gz',dtype={'code':str})
    data=json.loads((HERE/'results.json').read_text())
    assert data['source']==digest() and len(f)==3*data['days']
    for key in FUNDS:
        a=data['funds'][key]
        g=f[f.code==key]
        assert g.date.is_unique and g.date.is_monotonic_increasing
        assert len(g)==data['days'] and g.shock.sum()==a['n']
        assert a['net']==pytest.approx(g[g.shock].net.mean())
        assert a['baseline']==pytest.approx(g[~g.shock].gross.mean())
        assert a['diff']==pytest.approx(a['net']-a['baseline'])
        assert a['p']<=a['holm']<=1
        assert a['account']['nav']==pytest.approx(np.prod([1+t[2] for t in a['account']['closed']]))
        assert a['skip10']==pytest.approx(g[g.shock].net.sort_values().iloc[:-10].mean()-a['baseline'])
        assert all(x[1]<y[0] for x,y in zip(a['account']['closed'],a['account']['closed'][1:]))


def test_hac_with_independent_matrix():
    rng=np.random.default_rng(45)
    net=rng.normal(0,.02,200)
    flag=np.arange(len(net))%5==0
    gross=net+.001
    a=inference(net,gross,flag)
    d=np.where(flag,(net-a['net'])/flag.sum(),-(gross-a['baseline'])/(~flag).sum())
    weight=np.maximum(0,1-np.abs(np.subtract.outer(np.arange(200),np.arange(200)))/26)
    assert a['se']==pytest.approx(np.sqrt(d@weight@d))


def test_dual_feed():
    v=json.loads((HERE/'audit.json').read_text())
    a=json.loads((HERE/'results.json').read_text())['funds']['159915']['account']
    for k in ['nav','drawdown','cagr','n']:
        assert v['base'][k]==pytest.approx(a[k])
    assert v['base']['n']==v['tencent']['n']
    assert v['base']['cagr']==pytest.approx(v['tencent']['cagr'],abs=.0001)
