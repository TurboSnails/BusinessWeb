"""L-156. From repo root: research-py/.venv/bin/python -I docs/research/semiannual-2026-12-16/run.py"""
import hashlib
import json
import runpy
from pathlib import Path

import numpy as np
import pandas as pd

HERE = Path(__file__).resolve().parent
spec = hashlib.sha256((HERE/'SPEC.md').read_bytes()).hexdigest()
assert spec == '13fc617d49094126dac6610a8a7c3d4b0e7296fa9283d3eeff404f665dce191d'
prev = HERE.parent/'annual-rebalance-2026-12-16'
L = runpy.run_path(str(prev/'run.py'))['L']
old = json.loads((prev/'results.json').read_text())
names = ['semi'] + ['m'+str(i) for i in range(2, 7)]
candidates = names[1:] + ['two','three','six','split','band1','band2','band3','half']
bands = {'band1':.01, 'band2':.02, 'band3':.03}
prices = {'lv': pd.Series(L['LV_O']) / pd.Series(L['LV_C'])}
for i, code in enumerate(L['CODES']):
    dates, op, close = L['prices'](L['RAW'], code)
    prices[f't{i}'] = pd.Series(op/close, index=dates)
ratios = pd.DataFrame(prices)
ratios.index = pd.to_datetime(ratios.index.map(str))


def simulate(f, cost, fixed=False, opening=False, lag=0):
    # 开盘价在择时子账户完成当日开盘换手扣费后、日内涨跌前取值。
    idx = f.index
    val = f[['lv','t0','t1','t2','t3']].to_numpy()
    val = val/val[0]
    pos = f[['p0','p1','p2','p3']].to_numpy()
    oc = ratios.reindex(idx).to_numpy()
    common = np.isfinite(oc).all(axis=1)
    execs = val.copy()
    if opening:
        assert fixed
        execs[:,0] *= oc[:,0]
        execs[:,1:] *= np.where(pos, oc[:,1:], 1.)
    lv, timing = val[:,0], val[:,1:].mean(axis=1)
    l, t = execs[:,0], execs[:,1:].mean(axis=1)
    exposed = (execs[:,1:]*pos).mean(axis=1)/t
    starts = np.flatnonzero(idx.month[1:] != idx.month[:-1])+1
    paths, orders = {}, {}

    def single(k, step=6, phase=1, delay=0):
        a, b, last = .5, .5, 0
        nav = np.empty(len(f))
        trades = []
        for j in starts:
            if (idx[j].month-phase) % step:
                continue
            i = j + delay + lag
            while i < len(f) and not common[i]:
                i += 1
            if i >= len(f):
                break
            assert idx[i].month == idx[j].month
            pre = a*lv[i-1] + b*timing[i-1]
            gap = a*lv[i-1]/pre-.5
            if k in bands and abs(gap) <= bands[k]:
                continue
            nav[last:i] = a*lv[last:i]+b*timing[last:i]
            total = a*l[i]+b*t[i]
            move = gap*pre if fixed else (a*l[i]-b*t[i])/2
            if k == 'half':
                move *= .5
            turn = abs(move)*(1+exposed[i])/total
            a = (a-move/l[i])*(1-cost*turn)
            b = (b+move/t[i])*(1-cost*turn)
            assert min(a,b)>0 and abs(a*l[i]+b*t[i]-total*(1-turn*cost))<1e-10
            last = i
            trades.append((i, turn*total, move/total))
        nav[last:] = a*lv[last:]+b*timing[last:]
        orders[k], paths[k] = trades, nav

    paths['base'] = (lv+timing)/2
    orders['base'] = []
    for phase,k in enumerate(names,1):
        single(k, phase=phase)
    for k,step in [('jan',12),('quarter',3),('monthly',1)]:
        single(k,step)
    for k in [*bands,'half']:
        single(k)
    single('d5',delay=5)
    single('d10',delay=10)
    for k,keys in [('two',names[::3]),('three',names[::2]),('six',names),('split',['semi','d5','d10'])]:
        paths[k] = np.mean([paths[x] for x in keys],axis=0)
        orders[k] = [(i,amt/len(keys),None) for x in keys for i,amt,_ in orders[x]]
    for k in ['d5','d10']:
        paths.pop(k)
        orders.pop(k)
    return paths,orders


def metrics(paths, days):
    st = {k:(100*(v[-1]**(365.25/days)-1),100*(v/np.maximum.accumulate(v)-1).min()) for k,v in paths.items()}
    return {k:dict(ann=round(a,6),dd=round(d,6),**L['judge']((a,d),st['semi'])) for k,(a,d) in st.items()}


def evaluate(f,cost,detail=False,**kwargs):
    paths,orders = simulate(f,cost,**kwargs)
    idx = f.index
    rows = metrics(paths,(idx[-1]-idx[0]).days)
    if detail:
        for k,v in paths.items():
            rows[k].update(count=len(orders[k]),turn=round(100*sum(amt/v[i] for i,amt,_ in orders[k]),4))
    return rows


def main():
    cases, rolling, diagnostics = {}, {}, {}
    for cost in L['COSTS']:
        f = L['frame']('2020-01',old['end'],cost,'cash')
        for y in [2020,2023]:
            key = f'{y}-{cost}'
            rows = cases[key] = evaluate(f.loc[str(y):],cost,True)
            for k in ['base','semi','jan','quarter','monthly']:
                for col in ['ann','dd']:
                    assert rows[k][col] == old['cases'][key]['rows'][k][col], (key,k,col)
        windows = []
        for left in f.groupby(f.index.to_period('M')).head(1).index:
            right = left + pd.DateOffset(months=36)
            if right > f.index[-1]:
                break
            windows.append(evaluate(f.loc[left:right],cost))
        assert len(windows)==47
        rolling[str(cost)] = {k:dict(passes=sum(w[k]['passed'] for w in windows),
            wins=sum(int(w[k]['dR']>0) for w in windows),worst=min(w[k]['dR'] for w in windows),
            median=float(np.median([w[k]['dR'] for w in windows]))) for k in rows}
        diagnostics[str(cost)] = dict(
            fixed=evaluate(f,cost,fixed=True),open=evaluate(f,cost,fixed=True,opening=True),
            lag5=evaluate(f,cost,lag=5),through2025=evaluate(f.loc[:'2025'],cost),
            early=evaluate(L['frame']('2019-02',old['end'],cost,'cash'),cost),
            cash=evaluate(L['frame']('2020-01',old['end'],cost,'cash15'),cost))
    cost = .001
    f = L['frame']('2020-01',old['end'],cost,'cash')
    paths, orders = simulate(f,cost)
    idx = f.index
    keep = ~((idx[1:]>=L['STRONG'][0]) & (idx[1:]<=L['STRONG'][1]))
    joined = {k:np.r_[1., (v[1:]/v[:-1])[keep].cumprod()] for k,v in paths.items()}
    diag = diagnostics['0.001']
    diag['exStrong'] = metrics(joined,int(np.diff(idx.values.astype('datetime64[D]')).astype(int)[keep].sum()))
    # 以七月成交前的相同净值起步，比较到次年一月调仓前，包含七月手续费。
    july = []
    for i,_,move in orders['semi']:
        if idx[i].month != 7:
            continue
        end = next((j-1 for j,_,_ in orders['semi'] if j>i),len(f)-1)
        def ret(k):
            return 100*(paths[k][end]/paths[k][i-1]-1)
        july.append(dict(date=str(idx[i].date()),to=str(idx[end].date()),lvToTiming=round(move*100,4),
                         semi=round(ret('semi'),4),jan=round(ret('jan'),4),delta=round(ret('semi')-ret('jan'),4)))
    full = cases['2020-0.001']
    qualified, savings = [], []
    for k in candidates:
        r = full[k]
        passed = sum(c[k]['passed'] for c in cases.values())
        wins = [ro[k]['passes'] for ro in rolling.values()]
        if (k not in names and passed==4 and (r['dR']>=.1 or r['dD']<=-.5) and min(wins)>=29
            and all(diag[key][k]['passed'] for key in ['through2025','exStrong','fixed','lag5'])):
            qualified.append(k)
        if r['count']<=.75*full['semi']['count'] and r['dR']>=-.1 and r['dD']<=.1:
            savings.append(k)
        print(k, round(r['ann'],3),round(r['dd'],3),r['count'],r['turn'],passed,*wins,
              *(round(diag[key][k]['dR'],3) for key in ['through2025','exStrong','fixed','lag5','open']))
    print(qualified,savings,july)
    out=dict(spec=spec,cases=cases,rolling=rolling,diagnostics=diagnostics,july=july,
             qualified=qualified,savings=savings)
    (HERE/'results.json').write_text(json.dumps(out,indent=2,allow_nan=False)+'\n')


if __name__=='__main__':
    main()
