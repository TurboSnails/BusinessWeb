import gzip
import json
from xml.etree import ElementTree as ET

import numpy as np
import pandas as pd
import pytest
from replication import HERE,US,FEE,SIGNALS,snapshot,buy_hold,us_trade,Bar

OUT=json.loads((HERE/'results.json').read_text())
RULES=OUT['rules']
F=pd.read_csv(HERE/'daily.csv.gz')
AUDIT=json.loads((HERE/'audit.json').read_text())


def test_snapshot_and_windows():
    assert snapshot()==OUT['hashes']
    assert len(RULES)==8 and set(F.rule)==set(RULES)
    for k,a in RULES.items():
        f=F[F.rule==k]
        assert f.date.is_unique and f.date.is_monotonic_increasing
        assert f.date.iloc[0]==a['start'] and f.date.iloc[-1]==a['last_signal']
        if k.startswith('early'):
            assert max(f.exit)<'2013-04-01'
        if k.startswith('recent'):
            assert min(f.date)>'2023-08-23'
            assert a['cut']=='2025-10-30'


def test_no_csi_holiday_or_retrofit():
    prices=pd.Series(json.load(gzip.open(HERE/'indices.json.gz'))['CSI']).sort_index()
    early=pd.read_csv(SIGNALS,index_col='date').shock.loc['2014':]
    times=['2013-12-31',*list(early.index)]
    x=prices.loc[times].pct_change().dropna()<=-.02
    assert x.sum()==OUT['overlap']['proxy'] and (x&early).sum()==OUT['overlap']['both']
    z=F[F.rule=='recent_159915'].set_index('date')
    y=prices.loc[['2023-08-23',*list(z.index)]].pct_change().dropna()<=-.02
    assert (z.shock==y).all()


def test_us_ignores_cn_limit_and_buys_next_open():
    bars=[Bar(110,120,100) for _ in range(7)]
    bars[5].op=80
    t=us_trade(bars,0,FEE)
    assert t['filled'] and t['gross']==pytest.approx(80/110-1)
    assert t['net']==pytest.approx(80*(1-FEE)/(110*(1+FEE))-1)


@pytest.mark.parametrize('code',['QQQ','SPY','IWM'])
def test_us_five_day_return_from_quotes(code):
    r=json.loads((US/(code+'.json')).read_text())['chart']['result'][0]
    q=r['indicators']['quote'][0]
    days=pd.to_datetime(r['timestamp'],unit='s',utc=True).tz_convert('America/New_York').strftime('%Y-%m-%d')
    op=pd.Series(np.array(q['open'])/q['close']*r['indicators']['adjclose'][0]['adjclose'],index=days)
    z=F[F.rule=='us_'+code].set_index('date')
    ratio=(op.shift(-6)/op.shift(-1)).loc[z.index]
    np.testing.assert_allclose(ratio-1,z.gross,atol=1e-12,rtol=0)
    np.testing.assert_allclose(ratio*(1-FEE)/(1+FEE)-1,z.net,atol=1e-12,rtol=0)


def test_buy_hold_split_and_cash():
    d=pd.date_range('2023-01-02',periods=5).strftime('%Y-%m-%d').tolist()
    bars=[Bar(10,10,10),Bar(5,5,5,2),Bar(4,4,4,1,1),Bar(4,4,4),Bar(9,9,4)]
    a=buy_hold(d,bars,True)
    assert a['nav']==pytest.approx((8*(1-FEE)+2)/(10*(1+FEE)))


def test_ledger_compounding_and_gates():
    prev=0
    for i,(k,a) in enumerate(sorted(RULES.items(),key=lambda x:x[1]['p'])):
        z=F[F.rule==k]
        pos=z[z.shock]
        b=AUDIT['rules'][k]
        assert a['n']==len(pos)==a['before']['n']+a['after']['n']==b['used']+b['omitted']
        assert a['net']==pytest.approx((b['used']*b['selected_mean']+b['omitted']*b['omitted_mean'])/len(pos))
        assert a['skip10']==pytest.approx(pos.net.sort_values().iloc[:-10].mean()-z[~z.shock].gross.mean())
        assert a['diff']==pytest.approx(pos.net.mean()-z[~z.shock].gross.mean())
        prev=min(1,max(prev,(8-i)*a['p']))
        assert a['holm']==pytest.approx(prev)
        assert a['watch']==(a['holm']<=.05 and a['t']>=3 and a['n']>=100 and
            a['diff']>=.0025 and a['net']>0 and a['matched']['coverage']>=.6 and a['matched']['diff']>0
            and min(a['double'],a['skip10'],a['late'],a['before']['diff'],a['after']['diff'],a['account']['cagr'])>0)


def test_chart_and_account():
    m=pd.read_csv(HERE/'account.csv')
    a=RULES['recent_159915']['account']
    assert m.value.iloc[-1]==pytest.approx(a['nav'])
    assert (m.value/m.value.cummax()-1).min()==pytest.approx(a['drawdown'])
    for k in ('early_159915','recent_159915'):
        assert AUDIT['rules'][k]['tencent']['nav']==pytest.approx(RULES[k]['account']['nav'])
    points=ET.parse(HERE/'account.svg').find('.//{http://www.w3.org/2000/svg}polyline').attrib['points']
    assert len(points.split())==len(m)
