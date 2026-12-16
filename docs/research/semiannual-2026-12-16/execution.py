"""Post-hoc diagnostic. Freeze both the decision and amount, then shift only execution."""
import json
import runpy
from pathlib import Path

import numpy as np

HERE = Path(__file__).resolve().parent
m = runpy.run_path(str(HERE/'run.py'))
L, ratios = m['L'], m['ratios']
results = json.loads((HERE/'results.json').read_text())


def replay(f, cost, limit, lag, refresh):
    # Independent five-sleeve ledger. Timing sleeves share the transfer pro rata at execution.
    idx = f.index
    close = f[['lv','t0','t1','t2','t3']].to_numpy()
    pos = f[['p0','p1','p2','p3']].to_numpy()
    oc = ratios.reindex(idx).to_numpy()
    units = np.array([.5]+[.125]*4)/close[0]
    decisions, nav = [], np.ones(len(idx))
    pending = None
    for i in range(1,len(idx)):
        if idx[i].month in (1,7) and idx[i].month != idx[i-1].month:
            pending = i+lag
        if pending is not None and i>=pending and np.isfinite(oc[i]).all():
            t = i-1 if refresh else pending-lag-1
            prev = units*close[t]
            diff = prev[0] - prev.sum()/2
            fire = bool(abs(diff/prev.sum())>limit)
            decisions.append(dict(signal=str(idx[t].date()),execution=str(idx[i].date()),
                                  weight=round(100*prev[0]/prev.sum(),5),trade=fire))
            pending = None
            if fire:
                op = close[i]*np.where(np.r_[1,pos[i]],oc[i],1.)
                value = units*op
                changes = np.r_[-diff,diff*value[1:]/value[1:].sum()]
                fee = (abs(changes) @ np.r_[1,pos[i]])*cost
                units = (value+changes)/op*(1-fee/value.sum())
                assert min(units)>0
        nav[i] = units@close[i]
    return nav, decisions


out = {}
for cost in L['COSTS']:
    f = L['frame']('2020-01',results['july'][-1]['to'],cost,'cash')
    out[str(cost)] = {}
    for lag in [0,1,5,10]:
        for refresh in ([False,True] if lag else [False]):
            paths, history = {}, {}
            for k,b in [('semi',0),('band2',.02),('band3',.03)]:
                paths[k],history[k] = replay(f,cost,b,lag,refresh)
            rows = m['metrics'](paths,(f.index[-1]-f.index[0]).days)
            for k,r in rows.items():
                if not lag:
                    assert r==results['diagnostics'][str(cost)]['open'][k]
                r['trades'] = sum(d['trade'] for d in history[k])
            out[str(cost)][f'{lag}-{"refresh" if refresh else "freeze"}'] = dict(rows=rows,history=history)
            print(cost,lag,refresh,[(k,round(r['dR'],3),r['trades']) for k,r in rows.items()])
(HERE/'execution.json').write_text(json.dumps(out,indent=2,allow_nan=False)+'\n')

# 总览采用与 L-155 一致的收盘口径，次日开盘定额另列。
close = results['cases']['2020-0.001']
opening = out['0.001']['0-freeze']['rows']['band3']
baseline = json.loads((HERE.parent/'annual-rebalance-2026-12-16/overview.json').read_text())
assert all(close['semi'][k] == baseline['semi'][k] for k in ('ann', 'dd'))
assert close['semi']['count'] == baseline['semi']['trades']
assert results['july'][-1]['to'] == baseline['end']
summary = dict(close=close['band3'], opening=opening, wins=results['rolling']['0.001']['band3']['wins'])
(HERE/'overview.json').write_text(json.dumps(summary, indent=2, allow_nan=False)+'\n')
