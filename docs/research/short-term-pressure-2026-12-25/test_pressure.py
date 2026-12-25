import json
import numpy as np
import pandas as pd
import pytest
from pressure import HERE, RULES, masks, digest, summarize


def test_boundaries_and_recovery():
    r=np.array([-.01,.01,-.03,-.011,.011])
    e,v,ordinary,_=masks(r,np.full(5,-.02),np.full(5,-.03),np.zeros(5,int),
                         np.array([.75,1.5,1.,.751,1.499]))
    for key in ['D','G']:
        assert e[key].tolist()==[True,True,False,False,False]
    assert e['F'].tolist()==[False,False,True,False,False]
    assert (v['high'].astype(int)+v['low']+ordinary==1).all()
    assert ordinary.tolist()==[False,False,True,True,True]


def test_peer_excludes_self_and_minimum():
    r=np.r_[0.,np.full(10,-.02),0.,np.full(9,-.04)]
    e,_,_,shock=masks(r,r,r,np.repeat([0,1],[11,10]),np.ones(len(r)))
    assert shock and e['M'][0] and e['I'][0] and not e['I'][11]


def test_no_shock():
    r=np.zeros(12)
    e,*_=masks(r,r,r,np.zeros(12,int),np.ones(12))
    assert not any(z.any() for z in e.values())


def test_evidence():
    b=json.loads((HERE/'results.json').read_text())
    assert b['source']==digest() and b['last']<'2023-11-01'
    f=pd.read_csv(HERE/'daily.csv.gz')
    assert not f.duplicated(['day','key']).any()
    assert list(b['rules'])==RULES
    for key,a in b['rules'].items():
        z=f[(f.key==key)&(f.n>0)]
        assert a['n']==z.n.sum() and a['days']==len(z)
        assert a['net']==pytest.approx(z.net.mean())
        assert a['net']>=a['stress'] and a['net']>=a['loss']
        assert a['watch']==(a['screen'] and a['holm']<=.05)
        assert a['p']==max(a[k]['p_boot'] for k in 'ABC' if k in a)
        assert a['holm']>=a['p']
        if 'C' in a:
            assert z.cn.sum()/a['n']==pytest.approx(a['C']['coverage'])
            assert (z.net-z.normal).mean()==pytest.approx(a['C']['mean'])
        else:
            assert not z.cn.any()


def test_empty_branch_fails_closed():
    assert summarize('M_low',pd.DataFrame(dict(signals=[],n=[],raw_net=[])),[])['p']==1.


def test_calendar():
    z=pd.read_csv(HERE/'market.csv')
    f=pd.read_csv(HERE/'daily.csv.gz')
    assert z.date.is_unique and z.date.is_monotonic_increasing
    assert (z.shock==(z.change<=-.02+1e-10)).all()
    assert (f.day.map(z.set_index('date').shock)==f.panic).all()
    assert (f[f.key.str.startswith('M')].panic).all()
