"""Attribution of overlapping events, with a second 159915 cash ledger."""
import gzip
import json
import numpy as np
import pandas as pd
from replication import HERE, RAW, FEE


def attribute(f,a):
    f=f.reset_index(drop=True)
    f['buy']=f.date.shift(-1)
    # Any event lacking a next day in the signal panel must be aligned on the calendar tail.
    if f.shock.iloc[-1]:
        raise ValueError('last day missing entry date')
    hits=f.loc[f.shock].copy()
    busy=''
    used=[]
    for r in hits.itertuples():
        if r.buy>busy and r.filled:
            busy=r.exit
            used.append([r.buy,r.exit,r.net])
    assert [[d,x] for d,x,_ in used]==[row[:2] for row in a['account']['closed']]
    pnl=np.array([r[-1] for r in used])
    np.testing.assert_allclose(pnl,[r[2] for r in a['account']['closed']],rtol=0,atol=1e-12)
    missed=hits[~hits.buy.isin([t[0] for t in used])]
    compound=np.expm1(np.log1p(pnl).sum())
    assert abs(compound+1-a['account']['nav'])<1e-11
    return dict(used=len(used),selected_mean=pnl.mean(),omitted=len(missed),omitted_mean=missed.net.mean(),
                sum_simple=pnl.sum(),mean_log=np.log1p(pnl).mean(),compound=compound,
                last_four=np.prod(1+pnl[-4:])-1)


def replay(f,a,q):
    dates=sorted(d for d in q if a['start']<=d<=a['end'])
    assert dates[:-6]==list(f.date)
    assert not any(d in dates for d in ['2021-02-08','2021-02-09'])
    signal=set(f.loc[f.shock,'date'])
    shares=0.
    cash=1.
    nav=[]
    enter=-10
    pnl=[]
    for i,d in enumerate(dates):
        op,cl=q[d]
        if shares:
            if i-enter>=5 and op>q[dates[i-1]][1]*.905+1e-12:
                cash=shares*op*(1-FEE)
                shares=0.
                pnl.append([dates[enter],d,cash/cost-1])
        elif i and dates[i-1] in signal and op<q[dates[i-1]][1]*1.095-1e-12:
            enter=i
            cost=cash
            shares=cash/(op*(1+FEE))
            cash=0.
        nav.append(dict(date=d,value=cash+shares*cl,exposed=bool(shares)))
    assert not shares
    assert [r[:2] for r in pnl]==[r[:2] for r in a['account']['closed']]
    np.testing.assert_allclose([r[2] for r in pnl],[r[2] for r in a['account']['closed']],atol=1e-12,rtol=0)
    z=pd.DataFrame(nav).set_index('date')
    z['drawdown']=z.value/z.value.cummax()-1
    assert abs(cash-a['account']['nav'])<1e-12
    trough=z.drawdown.idxmin()
    peak=z.loc[:trough].value.idxmax()
    return z,dict(n=len(pnl),nav=cash,peak=peak,trough=trough,drawdown=z.drawdown.min(),
                  exposure=z.exposed.mean(),peak_value=z.loc[peak,'value'])


def plot(z):
    x=lambda i:72+i*824/(len(z)-1)
    y=lambda value:365-(value-.75)*324
    line=' '.join(f'{x(i):.1f},{y(v):.1f}' for i,v in enumerate(z.value))
    release=x(z.index.get_loc('2025-10-30'))
    svg=['<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 960 480" width="960" height="480" role="img" aria-labelledby="title">',
         '<title id="title">创业板 ETF 后期替代信号账户净值，起始 1，期末 0.990</title>',
         '<rect width="960" height="480" fill="#f6f9fb"/>',
         '<g font-family="system-ui, sans-serif" fill="#152f47" font-size="14">',
         '<text x="28" y="36" font-size="22" font-weight="650">创业板 ETF ｜ 急跌后持有五日的单账户净值</text>',
         '<text x="28" y="64">全指等权收盘跌幅达到 2% 后次日开盘买入 • 持仓时跳过新信号 • 单边 8 基点</text>',
         f'<rect x="{release}" y="90" width="{896-release}" height="277" fill="#e5eff5"/>']
    for v in [.8,1.,1.2,1.4,1.6]:
        svg.append(f'<path d="M72 {y(v)} H896" stroke="{("#97a9b7" if v==1 else "#cedbe4")}"/><text x="35" y="{y(v)+5}">{v:.1f}</text>')
    for d in [z.index[0],'2024-06-03','2025-01-02','2025-10-30','2026-06-01',z.index[-1]]:
        svg.append(f'<text x="{x(z.index.get_loc(d))}" y="395" text-anchor="middle">{d[:7]}</text>')
    svg.extend([f'<path d="M{release} 90 V365" stroke="#527791" stroke-dasharray="4 4"/>',
                f'<text x="{release+10}" y="112">指数发布后</text>',
                f'<polyline points="{line}" stroke="#006c76" stroke-width="2.6" stroke-linejoin="round" fill="none"/>',
                f'<text x="901" y="{y(z.value.iloc[-1])+4}" fill="#006c76">{z.value.iloc[-1]:.3f}</text>',
                '<text x="28" y="437" font-size="16" font-weight="600">42 笔成交　·　22 次持仓重叠　·　最大回撤 35.39%</text>',
                '<text x="28" y="462" fill="#536d82">按收盘估值。2025 年 10 月 30 日前，全指等权使用回溯点位。全期均为历史模拟。</text>',
                '</g></svg>'])
    (HERE/'account.svg').write_text('\n'.join(svg)+'\n')


def run():
    rules=json.loads((HERE/'results.json').read_text())['rules']
    f=pd.read_csv(HERE/'daily.csv.gz')
    q=json.load(gzip.open(HERE/'tencent.json.gz'))['quotes']
    raw=json.load(gzip.open(RAW))
    main={d:[o,c] for d,o,c,*_ in raw['kline']['159915_fqt0'] if
          '2011-12-09'<=d<='2013-03-29' or '2023-08-23'<=d<='2026-11-27'}
    assert set(main)==set(q)
    out=dict(days=len(main),open_diff=sum(main[d][0]!=q[d][0] for d in q),
             close_diff=sum(main[d][1]!=q[d][1] for d in q),rules={})
    for key,a in rules.items():
        z=f[f.rule==key]
        out['rules'][key]=attribute(z,a)
        if key.endswith('159915'):
            curve,audit=replay(z,a,q)
            out['rules'][key]['tencent']=audit
            if key=='recent_159915':
                curve.to_csv(HERE/'account.csv')
                plot(curve)
    (HERE/'audit.json').write_text(json.dumps(out,allow_nan=False,indent=2)+'\n')


if __name__=='__main__':
    run()
