import json
from types import SimpleNamespace
import pandas as pd
import numpy as np
import pytest
from japan import HERE,SECTORS,panel,market,execute,signals,contrast,hashes,FEE
from overlap import components
from context178 import by_history

read=lambda x:json.loads((HERE/x).read_text())


def test_carry_split_and_cash_no_double_count():
    bars=[SimpleNamespace(op=o,split=s,cash=c) for o,s,c in [(8,1,0),(5,2,.25),(4,1,.25)]]
    a,b=components(bars,0,1,2)
    assert a==pytest.approx(10.5/8-1)
    assert a+b==pytest.approx(9/8-1)
    assert components(bars,0,0,2)==pytest.approx((0,.125))
    assert components(bars,0,2,2)==pytest.approx((.125,0))


def test_union_from_sets():
    saved=read('overlap.json')
    for code,frame in pd.read_csv(HERE/'clusters.csv',dtype={'code':str}).groupby('code'):
        seen=set()
        own=set()
        for r in frame.itertuples():
            days=set(range(r.entry,r.exit))
            assert len(seen&days)==r.common
            assert len(own&days)==r.owner_common
            assert r.shared+r.extension-r.fees==pytest.approx(r.net)
            assert r.owner_shared+r.owner_extension==pytest.approx(r.gross)
            seen|=days
            if not r.skipped:
                own|=days
        assert len(seen)==saved[code]['all_filled']['days']-saved[code]['all_filled']['same_all']
        assert sum(frame.skipped)==saved[code]['skipped']['n']
        assert (frame.groupby('cluster').size()>=2).sum()==saved[code]['pair']['n']


def test_decision_order_and_dates():
    f=pd.read_csv(HERE/'jp_daily.csv.gz',dtype={'code':str},float_precision='round_trip')
    d=panel()
    assert '2020-10-01' not in d.index and '2025-07-15' in d.index
    assert (pd.to_datetime(d.index).weekday<5).all()
    px=d[SECTORS].to_numpy()
    p=np.r_[1.,np.cumprod(np.mean(px[1:]/px[:-1],axis=1))]
    lo=np.zeros(len(p),int)
    D=np.zeros(len(p),bool)
    N=np.zeros(len(p),bool)
    for i in range(20,len(p)):
        lo[i]=sum(px[i]<px[i-20:i].min(axis=0)*(1-1e-12))
        if i>=41:
            j=max(range(i-20,i),key=lambda j:(-p[j],j))
            N[i]=p[i]<p[j]*(1-1e-12)
            D[i]=N[i] and lo[i]<lo[j]
    for k,z in f.groupby('code'):
        idx=d.index.get_indexer(z.date)
        assert np.array_equal(z.D,D[idx])
        assert np.array_equal(z.C,(N&~D)[idx])
        assert np.array_equal(z.prior,[D[i-5:i].any() for i in idx])
        assert idx[-1]==len(d)-8


def test_impossible_buy_delayed_sell():
    q=[SimpleNamespace(live=True,ok=True,mark=10,open=10,cash=0.) for _ in range(8)]
    q[4].cash=.2
    q[5].live=False
    r=execute(q,0)
    assert r['end']==6 and r['net']==pytest.approx((10*(1-FEE)+.2)/(10*(1+FEE))-1)
    assert execute(q,5)['net']==0


@pytest.mark.parametrize('code',['1306','1321'])
def test_fund_actions_and_independent_windows(code):
    data=read('japan.json')
    assert data['source']==hashes()
    raw=panel()
    z,stats=market(code,raw)
    assert stats['min_ratio']>.95 and stats['max_ratio']<1.05
    assert z.cash.loc['2025-07-09' if code=='1306' else '2025-07-07']>0
    f=pd.read_csv(HERE/'jp_daily.csv.gz',dtype={'code':str}).query("code==@code")
    active=np.flatnonzero(z.live)
    cash=z.cash.cumsum().to_numpy()
    op=z.open.to_numpy()
    for lag,field in ((1,'net'),(2,'late')):
        b=np.arange(len(f))+lag
        end=active[np.searchsorted(active,b+5)]
        valid=z.live.to_numpy()[b]
        n=np.zeros(len(b))
        first,last=b[valid],end[valid]
        n[valid]=(op[last]*(1-FEE)+cash[last]-cash[first])/(op[first]*(1+FEE))-1
        np.testing.assert_allclose(n,f[field],rtol=0,atol=1e-12)
    s=data['rules'][code+'_S']
    t=data['rules'][code+'_T']
    assert s['account']==t['account'] and s['n']==t['n']
    assert by_history(f)['paid_difference']==pytest.approx(read('context.json')[code]['paid_difference'])
    for key,x,y in [('D',f.D,f.C),('S',f.D&f.prior,f.D&~f.prior),('T',f.D&f.prior,f.C&f.prior)]:
        a=data['rules'][code+'_'+key]
        assert a['n']==x.sum() and a['other']==y.sum()
        assert a['diff']==pytest.approx(f.loc[x,'net'].mean()-f.loc[y,'gross'].mean())
        assert np.prod([1+q[2] for q in a['account']['closed']])==pytest.approx(a['account']['nav'])


def test_hac_uses_missing_state_dates():
    rng=np.random.default_rng(95)
    n=200
    v=rng.normal(size=n)
    i=np.arange(n)
    x,y=i%9==0,i%9==1
    a=contrast(v-.1,v,x,y)
    u=x*(v-v[x].mean())/sum(x)-y*(v-v[y].mean())/sum(y)
    w=np.maximum(0,1-np.abs(i[None,:]-i[:,None])/26)
    assert a['t']==pytest.approx(a['diff']/np.sqrt(u@w@u))
