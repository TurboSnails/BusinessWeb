import json
import numpy as np
import pytest
from l173 import HERE,patterns,ref_c,RULES,tercile


def make():
    v=np.array([100,70,140,70,140,70,140,70,140,70,140.])[:,None]
    s=np.array([0,-1,1,-1,1,-1,1,-1,1,-1,1])[:,None]
    return v,s,np.arange(1.,61)[:,None]


def test_obvious_pattern():
    p,b=patterns(*make())
    assert [bool(x[0]) for x in p]==[True,True,True,True,False,False,True,True]
    assert all(not x[0] or y[0] for x,y in zip(p,b))


def test_doji_halts_and_equal_volumes():
    v,s,c=make()
    s[-1]=0
    p,_=patterns(v,s,c)
    assert not p[0][0] and not p[3][0] and not p[4][0]
    v,s,c=make()
    v[0]=np.nan
    p,_=patterns(v,s,c)
    assert p[0][0] and not p[2][0]
    v[-2]=np.nan
    assert not any(a[0] for a in patterns(v,s,c)[0])
    assert not any(a[0] for a in patterns(np.ones_like(v),s,c)[0])


def test_volume_ratio_and_inequality():
    v,s,c=make()
    v[1::2]=100
    v[2::2]=130
    assert patterns(v,s,c)[0][2][0]
    v[2::2]=129
    assert not patterns(v,s,c)[0][2][0]
    v[-3:]=np.array([[100.],[80.],[120.]])
    assert patterns(v,s,c)[0][1][0]


def test_price_only_reference_excludes_signal():
    labels=np.array([0]*7+[1]*4)
    allowed=np.ones(len(labels),bool)
    allowed[:2]=False
    eq=ref_c(labels,allowed,np.arange(len(labels)))
    np.testing.assert_allclose(eq[:7],4.)
    assert np.isnan(eq[7:]).all()
    np.testing.assert_array_equal(tercile(np.ones(6)),[0,0,1,1,2,2])


def test_saved_gates():
    summary=json.loads((HERE/'results.json').read_text())
    assert summary['last_exit']<'2023-11-01'
    assert list(summary['rules'])==RULES
    for a in summary['rules'].values():
        assert a['watch']==(a['screen'] and a['holm']<=.05)
        assert a['p']==max(a[k]['p_boot'] for k in 'ABC')
        assert a['n']<=a['signals']
        assert a['net']>=a['stress'] and a['gross']>=a['net']
        assert a['paid']>=a['C']['mean']-1e-12


def test_replication():
    main=json.loads((HERE/'results.json').read_text())['check']
    other=json.loads((HERE/'replica/l173_600_2022.json').read_text())
    for k,a in main.items():
        b=other[k]
        assert (a['sha256'],a['n'],a['missing'],a['stuck'])==(b['sha256'],b['signals'],b['no_fill'],b['stuck'])
        assert a['gross']==pytest.approx(b['gross_mean'],abs=1e-12)
        assert a['net']==pytest.approx(b['net_mean'],abs=1e-12)


def test_nonoverlap_and_zero_net():
    from span173 import aggregate
    import pandas as pd
    d=pd.bdate_range('2019-01-01',periods=22)
    z=aggregate([('A',d[0],400),('A',d[3],-200),('A',d[9],-199),
                 ('A',d[10],-5),('B',d[15],10),('B',d[16],-10),('B',d[21],100)],d)
    assert z.code.tolist()==['A','A'] and z.date.tolist()==[d[9],d[19]]
    assert z.buy.tolist()==[True,False]
