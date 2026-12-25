import json
import numpy as np
import pandas as pd
import pytest
from cost_check import audit_main
from lots import cost, orders, tape, TRACK
from panel import HERE, load
from rotation import KEYS, simulate, target_weights


def test_lots_underfunded_and_odd_lot_exit():
    q=np.array([[0.,0.,103.]])
    cash=np.array([1000.])
    goal=np.array([[800.,800.,0.]])
    px=np.ones(3)
    gap=np.zeros(3)
    fee,num=orders(q,cash,px,gap,goal,'sell')
    assert fee[0]==pytest.approx(5+103*.0007)
    assert num[0]==1 and q.sum()==0
    orders(q,cash,px,gap,goal,'buy')
    assert q.tolist()==[[500.,500.,0.]]
    assert cash[0]==pytest.approx(1103-1000-15-1103*.0007)
    assert cost(np.array([0.,100000.])).tolist()==pytest.approx([0.,100.])


def test_real_prices_and_actions():
    p=load()
    d,op,cl,og,cg,div,split=tape(p)
    assert len(div)>0 and len(split)>0
    valid=np.isfinite(og)
    np.testing.assert_allclose(((1+cg)/(1+og))[valid],(cl/op)[valid])
    assert (og[valid]>-1).all()


def test_saved_and_independent_nav():
    p=load()
    nav,*_=simulate(p,target_weights(p))
    saved=pd.read_csv(HERE/'nav.csv',index_col=0,parse_dates=True)
    pd.testing.assert_frame_equal(nav,saved,atol=5.1e-11,rtol=0)
    assert max(audit_main()['differences'].values())<1e-10


def test_annualized_attribution():
    a=json.loads((HERE/'attribution.json').read_text())
    assert list(a)==TRACK
    for k,x in a.items():
        assert x['first_day']==pytest.approx(x['day']+x['overnight'])
        assert x['first_excess']==pytest.approx(x['first_day']-x['day_pool']-x['overnight_pool'])
    res=json.loads((HERE/'results.json').read_text())
    assert list(res['comparisons'])==KEYS[1:]
    for x in res['comparisons'].values():
        assert x['watch']==(x['holm']<=.05 and all(all(r.values()) for r in x['gates'].values()))
