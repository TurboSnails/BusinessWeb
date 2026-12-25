import json
import numpy as np
import pandas as pd
import pytest
from l172 import HERE, historical, china, signals, returns, trades


def test_prefix_and_exact_zero():
    days=pd.bdate_range('2001-01-01',periods=300)
    r=pd.DataFrame(np.zeros((len(days),3)),index=days)
    r.iloc[270]=[.01,.02,-.03]
    before=signals(r.iloc[:271])
    r.iloc[271:]=np.nan
    pd.testing.assert_frame_equal(before,signals(r).iloc[:271])
    assert before.iloc[-1].trigger and not before.iloc[-1].up
    assert before.iloc[-1].cutoff==0.


def test_open_locks_and_suspension():
    x=np.ones((10,3))
    g=np.zeros_like(x)
    g[1,1]=.10
    g[6,0]=-.10
    g[7,0]=np.nan
    x[6:9,0]=[.9,np.nan,.8]
    x[6,1:]=[1.5,1.2]
    z,b,s=returns(x,g,np.array([1]))
    np.testing.assert_allclose(z,[[-.2,0.,.2]])
    assert b.tolist()==[[True,False,True]] and s.tolist()==[[True,False,False]]


def test_kf_day_by_day_replay():
    r,px,gap=historical()
    assert r.index.max().year==2000 and px.shape[1]==12
    f=trades((r,px,gap),1928,1)
    v=r.to_numpy()
    # Directly compound raw daily industry returns, independent of cumulative indexes.
    for i,row in f.iloc[::13].iterrows():
        t=row.day
        order=sorted(range(12),key=lambda k:v[t,k])
        assert row.gross==pytest.approx(np.prod(1+v[t+2:t+7,order[:2]],axis=0).mean()-1)
        assert row.A==pytest.approx(np.prod(1+v[t+2:t+7],axis=0).mean()-1)
        assert np.std(v[t])>np.percentile(np.std(v[t-252:t],axis=1),90)


def test_china_and_decomposition():
    x=trades(china(),2020,1)
    assert x.index.is_unique
    saved=json.loads((HERE/'results.json').read_text())['results']['cn']
    assert len(x)==saved['all']['base']['n']
    for row in json.loads((HERE/'decomposition.json').read_text()).values():
        assert row['total']==pytest.approx(row['timing']+row['selection'])
        assert row['matched_total']==pytest.approx(row['matched_timing']+row['matched_selection'])
