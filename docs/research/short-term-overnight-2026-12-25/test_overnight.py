import gzip
import json
import numpy as np
import pandas as pd
import pytest
from overnight import CODES, QUOTES, HERE, account, bookings, prices, schedule
from stress import stress


def test_order_age_and_limit():
    q=pd.DataFrame(dict(buygap=[0.,.10,0.,0.,0.,0.],sellgap=[0.,-.10,0.,0.,0.,0.],
                        overnight=np.ones(6),intraday=np.ones(6)))
    b=bookings(q)
    np.testing.assert_array_equal(b[2][0],[1,0,-1,0,1,-1])
    np.testing.assert_array_equal(b[2][1],[0,0,0,1,-1,0])
    r=(1-.001)/(1+.001)
    assert account(b,.001)[0,-1]==pytest.approx((r*r+r)/2)


def test_corporate_actions():
    bars=[['2016-12-30',10,10,10,10],['2017-01-03',10,10,10,10],
          ['2017-01-04',5,5,5,5],['2017-01-05',4.9,4.9,4.9,4.9]]
    raw=dict(kline={'510300_fqt0':bars},fhsp={'510300':dict(splits=[dict(date='2017-01-03',ratio='1:2')],
         dividends=[dict(ex='2017-01-05',per10=1)])})
    q=prices(raw,'510300')
    np.testing.assert_allclose(q.overnight,1)
    np.testing.assert_allclose(account(bookings(q),0),1)


@pytest.mark.parametrize('code',CODES)
def test_independent_cash_ledger(code):
    data=json.loads(gzip.decompress(QUOTES.read_bytes()))
    q=prices(data,code)
    check=pd.read_csv(HERE/'nav.csv')
    cash=np.array([.5,.5])
    shares=np.zeros(2)
    nav=[]
    last_buy=[-1,-1]
    for i,x in enumerate(q.itertuples()):
        if np.isfinite(x.cl):
            shares*=x.units
            shares*=1+x.cash/x.op
            j=i%2
            if x.buygap<.095 and cash[j]>0 and i+1<len(q):
                shares[j]=cash[j]/(1.001*x.op)
                cash[j]=0.
                last_buy[j]=i
            if x.sellgap>-.095:
                for k in range(2):
                    if k!=j or last_buy[k]<i:
                        cash[k]+=shares[k]*x.cl*.999
                        shares[k]=0.
            mark=x.cl
        nav.append(cash.sum()+mark*shares.sum())
    np.testing.assert_allclose(nav,check[code+'_roll'],rtol=0,atol=5.2e-11)
    counts=schedule(q)
    assert counts['test']['n']<=counts['pairs']<=stress(q)['all']['n']
