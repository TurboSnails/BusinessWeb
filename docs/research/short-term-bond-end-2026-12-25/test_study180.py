import json
import gzip
import hashlib
import numpy as np
import pandas as pd
import pytest
from study180 import load,MARKET,CAL,DIV,HERE,DATA,FEE,infer,adjust
from rates180 import RATES

TRADES=json.load(gzip.open(HERE/'trades.json.gz'))
OUT=json.loads((HERE/'results.json').read_text())
CHECK=json.loads((HERE/'check.json').read_text())

def test_input_hashes_and_dates():
    for name,digest in OUT['sources'].items():
        assert hashlib.sha256(((DATA if name.endswith('.gz') else HERE)/name).read_bytes()).hexdigest()==digest
    r=next(r for r in TRADES['TLT'] if r['month']=='2012-10')
    assert r['main']['buy']=='2012-10-26' and r['main']['sell']=='2012-10-31'
    assert r['late']['buy']=='2012-10-31' and r['late']['sell']=='2012-11-01'
    assert len(DIV['TLT']['div'])==291 and DIV['TLT']['div']['2012-11-01']==pytest.approx(.269553)
    assert DIV['511010']['div']['2025-09-23']==pytest.approx(1.45)
    assert DIV['IGLT.L']['div']['2025-05-15']==pytest.approx(.2054)

@pytest.mark.parametrize('k',MARKET)
def test_replay_from_raw(k):
    days=CAL[MARKET[k]]
    raw=load(k)['rows']
    loc={d:i for i,d in enumerate(days)}
    a=np.array([raw.get(d,[None]*6) for d in days],dtype=float)
    cash=np.cumsum([DIV[k]['div'].get(d,0.) for d in days])
    flags=[]
    for h in [1,0]:
        flags.append((a[:,0]>0)&(a[:,1]>0)&(a[:,4]>0)&(a[:,h]<=a[:,2])&(a[:,h]>=a[:,3]))
    indices=[np.flatnonzero(x) for x in flags]
    records=TRADES[k]
    stats=OUT['results'][k]
    assert [r['month'] for r in records]==pd.period_range(stats['start'],'2026-10',freq='M').astype(str).tolist()
    returns=[]
    excess=[]
    path=[1.]
    fee0=CHECK[k]['break_even_bp']/1e4
    zero=[]
    for r in records:
        monthly=[d for d in days if d.startswith(r['month'])]
        if MARKET[k]=='XNYS' and r['month']=='2012-10':
            monthly=sorted(monthly+['2012-10-29','2012-10-30'])
        for tr,offset in zip([r['main']]+r['control'],[0,5,10,15]):
            assert tr['due']==monthly[-1-offset]
            assert tr['buy']==(monthly[-4-offset] if len(monthly)>=offset+4 else days[loc[monthly[0]]-1])
        assert len(r['control'])==sum(len(monthly)>=z+3 for z in (5,10,15))
        for w in r['weekday']:
            assert pd.Timestamp(w['due']).dayofweek==pd.Timestamp(r['main']['due']).dayofweek
            assert w['due']<=r['main']['buy']
        for late,orders in enumerate([[r['main']]+r['control']+r['weekday'],[r['late']]+r['late_control']]):
            for j,tr in enumerate(orders):
                b,d=loc[tr['buy']],loc[tr['due']]
                if late:
                    base=([r['main']]+r['control'])[j]
                    assert b==loc[base['buy']]+1 and d==loc[base['due']]+1
                assert tr['filled']==flags[late][b]
                if not tr['filled']:
                    assert tr['net']==tr['gross']==0 and not tr['sell']
                    continue
                e=indices[late][np.searchsorted(indices[late],d)]
                assert days[e]==tr['sell']
                buy,sell=a[[b,e],1-late]
                pnl=sell-buy+cash[e]-cash[b]
                def net(f):
                    return (pnl-f*(buy+sell))/(buy*(1+f))
                assert abs(tr['net']-net(FEE[k]))<1e-12 and abs(tr['gross']-net(0))<1e-12
                if not late and not j:
                    zero.append(net(fee0))
                    equity=path[-1]
                    path.append(equity/(1+FEE[k]))
                    last=buy
                    for i in range(b+1,e):
                        if flags[0][i]: last=a[i,1]
                        path.append(equity*((last+cash[i]-cash[b])/buy)/(1+FEE[k]))
                    path.append(equity*(1+net(FEE[k])))
        returns.append(r['main']['net'])
        excess.append(returns[-1]-np.mean([t['gross'] for t in r['control']]))
    assert abs(sum(zero))<1e-10
    assert np.mean(returns)==pytest.approx(stats['net'])
    assert np.mean(excess)==pytest.approx(stats['diff'])
    assert np.mean(excess[-94:])==pytest.approx(stats['recent'])
    assert path[-1]==pytest.approx(stats['account']['nav'])
    assert min(np.array(path)/np.maximum.accumulate(path))-1==pytest.approx(stats['account']['dd'])

def test_hac_holm():
    x=np.random.default_rng(15).standard_normal(41)
    w=np.arange(len(x))
    mat=np.maximum(0,1-abs(w[:,None]-w[None,:])/7)
    assert infer(x)['t']==pytest.approx(x.sum()/np.sqrt((x-x.mean())@mat@(x-x.mean())))
    results=json.loads(json.dumps(OUT['results']))
    for a,p in zip(results.values(),[.03,.001,.01,.009,.4,.06,.8]): a['p']=p
    adjust(results)
    assert [a['holm'] for a in results.values()]==pytest.approx([.12,.007,.054,.054,.8,.18,.8])

def test_rates_and_bridge():
    curve=pd.DataFrame.from_dict(json.load(gzip.open(RATES))['rows'],orient='index')
    assert curve.index.is_unique and curve.index.max()==max(r['main']['sell'] for r in TRADES['TLT'])
    for k,term in [('TLT','20 Yr'),('IEF','10 Yr'),('SHY','2 Yr')]:
        dates=[[t['buy'],t['sell']] for r in TRADES[k] for t in [r['main']]+r['control']]
        x=curve[term].reindex(np.ravel(dates)).to_numpy().reshape(-1,4,2)
        changes=np.diff(x,axis=2)[:,:,0]
        gap=changes[:,0]-changes[:,1:].mean(axis=1)
        assert np.isfinite(gap).sum()==CHECK[k]['all']['n']
        assert np.nanmean(gap)*100==pytest.approx(CHECK[k]['all']['gap_bp'])
    b=CHECK['TLT']['bridge']
    assert b['initial']+b['entry_effect']+b['exit_effect']==pytest.approx(b['late'])
