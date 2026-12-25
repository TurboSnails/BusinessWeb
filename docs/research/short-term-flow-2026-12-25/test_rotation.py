import numpy as np
import pandas as pd
import pytest
from panel import adjust, factors, load
from rotation import rebalance, target_weights, simulate, holm, KEYS


def test_split_date_and_dividend():
    d = pd.Index(['2022-01-03','2022-01-04','2022-01-05','2022-01-06'])
    bars = [[x,p,p,p,p] for x,p in zip(d,[10.,10.,5.,4.9])]
    a = adjust(bars,pd.Series([10.,20.,20.,20.],index=d),
               dict(splits=[dict(date=d[1],ratio='1:2')], dividends=[dict(ex=d[3],per10=1.)]),d)
    np.testing.assert_allclose(a['close'],1.)
    np.testing.assert_allclose(a['shares'],10.)
    np.testing.assert_allclose(a['size'],[100.,100.,100.,98.])


def test_no_borrowing_and_blocked_legs():
    h = np.array([[.6,.2,0.,0.]])
    cash = np.array([.2])
    now, cash, turn, n = rebalance(h,cash,np.array([[0,0,.5,.5]]),np.array([-.1,0.,.1,0.]),.001)
    assert now[0,0] == .6 and now[0,2] == 0 and n.item() == 2
    assert (cash>=0).all() and now.sum()+cash.item()+turn.item()*.001 == pytest.approx(1.)
    now,_,_,_ = rebalance(h,np.array([.2]),np.array([[0.,0.,1.,0.]]),np.array([np.nan]*4),.001)
    np.testing.assert_array_equal(now,h)


def test_forward_data_cannot_change_targets():
    p = load()
    w = target_weights(p)
    assert w.shape[1] == len(KEYS)
    assert np.min(factors(p)[0].loc['2020':].sum(axis=1)) >= 6
    cut = p['open'].index.searchsorted('2021-09-10')
    truncated = target_weights({k:v.iloc[:cut] for k,v in p.items()})
    np.testing.assert_array_equal(truncated,w[:cut])


def test_two_session_delay_and_terminal_fees():
    d = pd.bdate_range('2020-01-01',periods=9).strftime('%Y-%m-%d')
    q = pd.DataFrame({'asset':[1.,2.,2.,3.,3.,3.,3.,3.,3.]},index=d)
    w = np.ones((len(q),len(KEYS),1))
    frame,*_ = simulate(dict(open=q,close=q,gap=q*0),w,fee=.001)
    assert frame.iloc[1,0] == 1
    assert frame.iloc[-1,0] == pytest.approx((1.5*.999/1.001 + .999/1.001 + 3)/5)
    assert holm(dict(a=.03,b=.01,c=.99)) == pytest.approx(dict(a=.06,b=.03,c=.99))


def test_tied_combined_scores_resolve_in_code_order():
    p = load()
    t = p['open'].index.get_loc('2020-01-02')
    w = target_weights(p)[t,KEYS.index('strong_out')]
    assert w[p['open'].columns.get_loc('159928')] == .25
    assert w[p['open'].columns.get_loc('515880')] == 0
