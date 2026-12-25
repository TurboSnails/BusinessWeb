import numpy as np
from l171 import TYPES,signals,benchmark,lift_data,END,CUT


def test_unlocked_names_are_always_excluded():
    labels=np.array([0]*7+[1]*5)
    v=np.arange(12,dtype=float)
    ok=np.ones(len(v),bool)
    ok[[0,1,7]]=False
    v[[0,1,7]]=10000
    x=benchmark(labels,ok,v)
    np.testing.assert_allclose(x[:7],4.)
    assert np.isnan(x[7:]).all()


def test_signal_boundaries():
    x=signals(np.array(TYPES),np.array([0,-.01,0,-.01]),np.array([1.5,1.5,.8,.8]),
              np.array([-.02,-.02,.01,0]),np.array([0,-.02,0,0]))
    np.testing.assert_array_equal(x[1:5],np.eye(4,dtype=bool))
    np.testing.assert_array_equal(x[5:9],np.eye(4,dtype=bool))
    np.testing.assert_array_equal(x[9],[1,0,0,0])


def test_source_window():
    x=lift_data()
    assert x.free_date.max()<=END<CUT and len(x)>10000


def test_closest_excludes_same_day_unlock_and_other_board():
    from audit171 import neighbors
    age=np.array([900,902,915,901,905,908,906,901,1300])
    board=np.array([1,2,1,1,1,1,1,1,1])
    other=np.array([0,1,1,1,1,1,1,0,1],bool)
    ids=neighbors(age,np.ones(9),np.zeros(9),board,other,0)
    assert set(ids)=={2,3,4,5,6}
    other[2]=False
    assert not len(neighbors(age,np.ones(9),np.zeros(9),board,other,0))


def test_accounts_and_filters():
    from l171 import HERE,RULES,json
    main=json.loads((HERE/'results.json').read_text())['results']
    assert list(main)==RULES
    for row in main.values():
        assert row['signals']>=row['n']>=row['days']
        assert row['account']['end_positions']==0
        assert row['account']['mean_exposure']<=row['account']['peak_exposure']<=1
        assert row['candidate']==(row['screen'] and row['holm']<=.05)
