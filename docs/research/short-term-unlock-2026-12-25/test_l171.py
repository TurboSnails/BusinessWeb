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
