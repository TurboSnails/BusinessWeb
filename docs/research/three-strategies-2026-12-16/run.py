"""L-154. Run from repository root: research-py/.venv/bin/python -I docs/research/three-strategies-2026-12-16/run.py"""
import hashlib
import json
import runpy
import subprocess
import sys
from pathlib import Path

import numpy as np
import pandas as pd

HERE = Path(__file__).resolve().parent
R = HERE.parent
ROOT = R.parents[1]
SPEC = hashlib.sha256((HERE/'SPEC.md').read_bytes()).hexdigest()
assert SPEC == '47f0b7cf826e28fb010303bb06712fcfe992aa1d634f679230ea8f186664d4a2'
sys.dont_write_bytecode = True


def stats(r, hk=False):
    assert r.notna().all() and r.min() > -1
    years = len(r)/252 if hk else (r.index[-1]-r.index[0]).days/365.25
    nav = np.r_[1, (1+r).cumprod().values]
    return 100*(nav[-1]**(1/years)-1), 100*(nav/np.maximum.accumulate(nav)-1).min()


def beats(a, b):
    diff = a[0]-b[0]
    return bool(diff > abs(a[1])-abs(b[1]) and diff >= -1)


def table(df, hk=False):
    s = {k: stats(v, hk) for k, v in df.items()}
    return {k: dict(ann=round(a, 6), dd=round(d, 6), base=beats((a,d),s['base']),
                    hold=beats((a,d),s['hold'])) for k,(a,d) in s.items()}


def report(df, starts, hk=False):
    assert df.notna().all().all() and df.index.is_unique and df.index.is_monotonic_increasing
    out = {}
    for start in starts:
        part = df.loc[start:].copy()
        if not hk:
            part.iloc[0] = 0
        out[start] = table(part, hk)
    if hk:
        out['early'] = table(df.loc[:'2014'], True)
    months = df.groupby(df.index.to_period('M')).last().index
    # 只用完整的内部月份
    tests = []
    for m in months[1:-36]:
        part = df.loc[str(m):str(m+35)].copy()
        if not hk:
            part = pd.concat([df.loc[:str(m-1)].tail(1)*0,part])
        tests.append(table(part,hk))
    out['worstExcess'] = {k:round(min(t[k]['ann']-t['base']['ann'] for t in tests),3) for k in df}
    out['rolling'] = dict(n=len(tests), **{k:{key:sum(t[k][key] for t in tests) for key in ('base','hold')} for k in df})
    return out


def hongkong():
    sys.path.insert(0, str(ROOT/'research-py'))
    import factorlab.factors
    from factorlab import evaluate as ev
    from factorlab.backtest import _backtest, select_top, tie_keys, first_formable
    spec = ev.get('hk_vqs52')
    fields = sorted(set(ev.PANEL_FIELDS) | set(spec.needs) | {'open_adj'})
    data = ev.data_mod.load_market('hk', fields, mode='explore')
    panel = data.panel
    days = ev.trading_days(panel['close_adj'])
    dates = ev.rebalance_dates(days, 'M')
    uspec = ev.UniverseSpec().resolved('hk')
    adv = ev.AdvCache(panel['amount'], uspec.amount_window)
    mask = ev.build_universe(panel, dates,'hk',data.securities,uspec,adv=adv)
    mask.loc[:,~mask.columns.isin(ev.split_codes(mask.columns,'explore',ev.Lockbox().explore_frac))] = False
    raw = spec(panel,dates).reindex(columns=mask.columns)
    f = ev.standard_pipeline(raw, mask, 5., None, None, 'zscore')
    _, ends = ev._forward_returns(panel, dates, 'open', data.securities, -1.)
    z = dates[ev.Lockbox().period_in_zone(dates, ends.reindex(dates), 'hk','explore')]
    end = ev.execution_days(days,pd.DatetimeIndex([ends[z[-1]]]),'open').iloc[0]
    if pd.isna(end):
        end = ends[z[-1]]
    assert str(ends[z[-1]].date()) == '2023-09-29'
    print('data',data.snapshot, len(z),z[0],z[-1],end,flush=True)
    f, mask = f.loc[z], mask.loc[z]
    start = first_formable(f,mask,10)
    f, mask = f.loc[start:].where(mask),mask.loc[start:]
    priority = f.copy()
    keys = tie_keys(f.columns)
    old = np.zeros(len(keys),bool)
    for i, scores in enumerate(f.to_numpy()):
        if np.isfinite(scores).sum() < 10:
            continue
        adjusted = scores.copy()
        adjusted[old & select_top(scores,keys,.3)] += 100
        old = select_top(adjusted, keys, .2)
        priority.iloc[i] = adjusted
    variants = {'base':(f,.2),'hold':(mask.astype(float).where(mask),1.),
                'wider':(f,.3),'quarter':(f.iloc[::3],.2),'buffer':(priority,.2)}
    net, stress, execution = {},{},{}
    for k,(signal,q) in variants.items():
        bt = _backtest(signal,panel,'hk',mask.loc[signal.index],weighting='equal',top_q=q,
                       min_names=10, securities=data.securities,adv=adv,end=end)
        net[k] = bt.returns
        cost = bt.costs.reindex(bt.returns.index,fill_value=0.)
        assert np.allclose((1+bt.gross)*(1-cost)-1,bt.returns)
        stress[k] = (1+bt.gross)*(1-2*cost)-1
        execution[k] = dict(grossAnnual=round(stats(bt.gross,True)[0],3),turnYear=round(bt.turnover.sum()*252/len(bt.returns),3),
                            costPct=round(100*bt.stats['cost_annual'],3),capacity=bt.capacity)
        print(k,bt.stats['cagr'],bt.stats['maxdd'],execution[k],flush=True)
    hist = next(json.loads(line) for line in (ROOT/'research-py/factor-ledger/hk.jsonl').read_text().splitlines()
                if '20261127T210208501597-hk_vqs52' in line and 'evaluate' in line)
    a,d = stats(net['base'],True)
    print('history',hist['data_snapshot'],hist['stats']['bt_start'],hist['stats']['bt_equal_top_cagr'],flush=True)
    if hist['data_snapshot'] == data.snapshot:
        assert abs(a-100*hist['stats']['bt_equal_top_cagr']) < .01 and abs(d-100*hist['stats']['bt_equal_top_maxdd']) < .01
    # 单独隔离快照和起点差异，统一到已发表探索区首个调仓月。
    align = pd.Timestamp(hist['stats']['bt_start'])
    replay = _backtest(f.loc[align:],panel,'hk',mask.loc[align:],weighting='equal',top_q=.2,
                       min_names=10,securities=data.securities,adv=adv,end=end)
    return dict(aligned=stats(replay.returns,True),start=str(start.date()),end=str(end.date()),snapshot=data.snapshot,execution=execution,
                archived=dict(snapshot=hist['data_snapshot'],start=hist['stats']['bt_start'],
                              cagr=hist['stats']['bt_equal_top_cagr'],dd=hist['stats']['bt_equal_top_maxdd']),
                normal=report(pd.DataFrame(net),['2005','2015'],True),
                stress=report(pd.DataFrame(stress),['2005','2015'],True))


def lowvol():
    sys.path.insert(0,str(R/'dividend-spread-variants-2026-11-30'))
    import _base as b
    raw = subprocess.check_output(['git','show','2577f4645:public/data/equity-bond-spread.json'],cwd=ROOT)
    page = json.loads(raw)
    rows = page['rows']
    erp = pd.Series([r[1] for r in rows],index=pd.to_datetime([r[0] for r in rows]))
    erp = erp[~erp.index.duplicated(keep='last')]
    ma = erp.rolling(750,min_periods=375)
    z = ((erp-ma.mean())/ma.std(ddof=0)).reindex(b.CAL,method='ffill')
    w = pd.Series(np.where(z>=1,.7,np.where(z>-1,.5,.3)),index=b.CAL)
    monthly = w.where(w.index.isin(b.DECISION)).ffill().shift().to_numpy()
    w = w.shift().to_numpy()
    rows = json.loads(b.EXTRA.read_text())['lowvol']['rows']
    lv = pd.Series([float(r[1]) for r in rows],index=pd.to_datetime([r[0] for r in rows]))
    lv = lv[~lv.index.duplicated(keep='last')]
    lv = lv[lv.index.strftime('%m-%d')!='01-01'].reindex(b.CAL).ffill()
    rlv, rhs = lv.pct_change().values, b.TR.pct_change().values
    old = b.run_timing(b.TR)['position']
    gold, dead = b.macd_cross(b.TR)
    new = np.zeros(len(old))
    for i in range(121,len(old)):
        new[i] = not dead[i-1] if new[i-1] else gold[i-1] and b.BULL[i-1]
    start = b.POS[pd.Timestamp('2014-01-02')]
    assert str(b.CAL[-1].date()) == '2026-11-27'

    def simulate(weight, timing, legacy=False, changes=False):
        a, h = weight[start-1], (1-weight[start-1])*timing[start-1]
        daily = []
        turns = 0
        for i in range(start,len(w)):
            l = a*(1+rlv[i]-fee/252)
            t = h*(1+rhs[i]-b.FEE)
            gross = l + t + (1-a-h)*(1+b.RF)
            x,y = weight[i], (1-weight[i])*timing[i]
            if changes and weight[i]==weight[i-1] and timing[i]==timing[i-1]:
                x,y = l/gross,t/gross
            turnover = (abs(x-a)+abs(y-h)) if legacy else (abs(x-l/gross)+abs(y-t/gross))
            turns += turnover
            a,h = x,y
            daily.append(gross*(1-cost*turnover)-1)
        return pd.Series([0]+daily,index=b.CAL[start-1:]),round(turns*365.25/(b.CAL[-1]-b.CAL[start-1]).days,3)

    out = {}
    for mode,cost,fee in [('normal',.001,.002),('stress',.002,.006)]:
        half = np.full(len(w),.5)
        runs = {'legacy':simulate(w,old,True),'delayed':simulate(w,new,True),
                'base':simulate(w,new),'changes':simulate(w,new,changes=True),
                'monthly':simulate(monthly,new),'fixed':simulate(half,new),
                'hold':simulate(half*0,half*2),'lv':simulate(half*2,half*0),
                'cashHalf':simulate(half,half*0)}
        df = pd.DataFrame({k:v[0] for k,v in runs.items()})
        res = report(df,['2013-12-31','2019-12-31','2022-12-30'])
        first = df.loc[:'2020-06']
        second = df.loc['2020-06-30':].copy()
        second.iloc[0] = 0
        res['early'], res['late'] = table(first), table(second)
        res['turnYear'] = {k:v[1] for k,v in runs.items()}
        keep = (df.index<'2021-02-01')|(df.index>'2024-02-29')
        cut = df[keep].copy()
        gap = df.index[~keep][-1]-df.loc[:'2021-01'].index[-1]
        cut.index = cut.index.where(cut.index<'2021-02-01',cut.index-gap)
        res['exStrong'] = table(cut)
        out[mode] = res
    print(out['normal']['2013-12-31'])
    original = out['normal']['2013-12-31']['legacy']
    assert abs(original['ann']-9.09)<.01 and abs(original['dd']+20.23)<.01
    return out


# 仅供复现 486fc9b6e 的历史结果。
def legacy_prices(raw, code):
    # 与 L-151 相同：L-088 现金分红以两套价格的差值还原，拆分日使用复权比值。
    a, b = raw[code + '_fqt0'], raw[code + '_fqt1']
    dates = [r[0] for r in a]
    assert dates == [r[0] for r in b]
    o, c = np.array([r[1:] for r in a]).T
    ao, ac = np.array([r[1:] for r in b]).T
    div = -np.diff(c - ac)
    div = np.where((div > .0015) & (code in ('510300', '510880', '159915')), div, 0)
    split = abs(c[1:] / c[:-1] - 1) > .25
    close = np.r_[1, np.cumprod(np.where(split, ac[1:] / ac[:-1], (c[1:] + div) / c[:-1]))]
    op = np.r_[o[0] / c[0], close[:-1] * np.where(split, ao[1:] / ac[:-1], (o[1:] + div) / c[:-1])]
    return dates, op, close


def original_data(l):
    import types
    prices = legacy_prices
    engine = l['E']
    x = dict(l, prices=prices)
    a,_,b = prices(x['RAW'],'510300')
    c,_,d = prices(x['RAW'],'510880')
    x['BULL'] = engine.ratio_timing(a,b,c,d)
    leg = types.FunctionType(l['leg'].__code__,x)
    x['LEGS'] = {(cost,idle):[leg(code,cost,idle) for code in x['CODES']]
                 for cost in x['COSTS'] for idle in ('cash','cash15')}
    x['HOLD'] = [pd.Series(v,index=pd.to_datetime(dates)) for dates,_,v in
                 (prices(x['RAW'],code) for code in x['CODES'])]
    return x


def etfs(l,original):
    out = {}
    for mode,cost in [('normal',.001),('stress',.002)]:
        def panel(idle):
            cols = {f'h{k}':v for k,v in enumerate(l['HOLD'])}
            for k,(nav,pos) in enumerate(l['LEGS'][cost,idle]):
                cols[f't{k}'],cols[f'p{k}'] = nav,pos
            d = pd.DataFrame(cols).sort_index().ffill().loc['2018-01-02':'2026-11-27']
            assert d.notna().all().all()
            return d
        base = panel('cash')
        cash = panel('cash15')
        def equal(f, prefix, drop=None):
            x = f[[prefix+str(k) for k in range(4) if k!=drop]]
            return (x/x.iloc[0]).mean(axis=1)
        delayed = {}
        for k,code in enumerate(l['CODES']):
            dates, op, close = l['prices'](l['RAW'],code)
            gold,dead = l['E'].macd_cross(close)
            fast,slow = [pd.Series(close).ewm(span=v,adjust=False).mean() for v in (12,26)]
            dif = fast-slow
            above = (dif > dif.ewm(span=9,adjust=False).mean()).values
            pos = np.zeros(len(close))
            for i in range(122,len(pos)):
                pos[i] = not dead[i-1] if pos[i-1] else (gold[i-2] and l['BULL'][dates[i-2]]
                                      and above[i-1] and l['BULL'][dates[i-1]])
            before = np.r_[0,pos[:-1]]
            r = (1+before*(op/np.roll(close,1)-1))*(1-cost*abs(pos-before))*(1+pos*(close/op-1))
            delayed['t'+str(k)] = pd.Series(r.cumprod(),index=pd.to_datetime(dates))
        delay = pd.DataFrame(delayed).reindex(base.index,method='ffill').ffill()
        assert delay.notna().all().all()
        positions = base[['p'+str(k) for k in range(4)]].values
        growth = base[['t'+str(k) for k in range(4)]].pct_change().fillna(0).values+1
        v = np.ones(4)*.25
        annual = [1.]
        for i in range(1,len(base)):
            v *= growth[i]
            if base.index[i].year != base.index[i-1].year:
                fee = cost * (abs(v-v.mean()) @ positions[i])
                v[:] = (v.sum()-fee)/4
            annual.append(v.sum())
        nav = pd.DataFrame(dict(hold=equal(base,'h'),base=equal(base,'t'),annual=annual,
                                delay=equal(delay,'t'),cash=equal(cash,'t')))
        starts = ['2018','2023','2025']
        res = report(nav.pct_change().fillna(0),starts)
        # 事后诊断：截掉近期行情，观察延迟确认的收益是否集中在最后两年。
        res['before2025'] = table(nav.loc[:'2024'].pct_change().fillna(0))
        res['exclude'] = {}
        for k,code in enumerate(l['CODES']):
            subset = pd.DataFrame(dict(base=equal(base,'t',k),hold=equal(base,'h',k)))
            res['exclude'][code] = {y:table(subset.loc[y:].pct_change().fillna(0)) for y in starts}
        out[mode] = res
        if not original:
            res['halfLowvol'] = {}
            for origin in ['2018','2020']:
                vals = base.loc[origin:]
                t = equal(vals,'t').loc['2020':]
                lv = l['LV'].reindex(t.index).ffill()
                mix = (lv/lv.iloc[0]+t/t.iloc[0])/2
                res['halfLowvol'][origin] = stats(mix.pct_change().fillna(0))
    if not original:
        return out
    prior = json.loads((R/'strategy-optimization-2026-12-16/results.json').read_text())
    for case in prior['cases']:
        if case['group']=='etf':
            current = out['stress' if case['stress'] else 'normal'][case['start'][:4]]
            for k in ('hold','base'):
                for stat in ('ann','dd'):
                    assert round(current[k][stat], 3) == case['rows']['timing' if k=='base' else k][stat]
    return out


if __name__ == '__main__':
    l = runpy.run_path(str(R/'lowvol-broad-2026-12-16/run.py'))
    results = dict(spec=SPEC,lv=lowvol(),originalEtf=etfs(original_data(l),True),etf=etfs(l,False),hk=hongkong())
    for group, variants, periods in [('lv',['changes','monthly','fixed'],['2013-12-31','2019-12-31']),
                                      ('etf',['annual','delay'],['2018','2023']),
                                      ('hk',['wider','quarter','buffer'],['2005','2015'])]:
        g = results[group]
        g['passes'] = {k:sum(g[m][p][k]['base'] and g[m][p][k]['hold']
                              for m in ['normal','stress'] for p in periods) for k in variants}
    (HERE/'results.json').write_text(json.dumps(results,indent=2,allow_nan=False)+'\n')
