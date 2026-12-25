"""L-164. Long-only weekly rotation. One fifth of initial capital in each of five independent sleeves."""
import hashlib
import json
import subprocess

import numpy as np
import pandas as pd

from panel import load, factors, HERE, SHARES, QUOTES

KEYS = ['equal','momentum','reversal','lowvol','create','redeem','net_create','net_redeem',
        'persistent','stable','strong_out','strong_in','weak_out','weak_in']
PARENT = dict(strong_out='momentum',strong_in='momentum',weak_out='reversal',weak_in='reversal')


def rank(x):
    return x.rank(axis=1, pct=True)


def scores(flow, mom, vol, streak):
    """High is selected. Remove same-day cross-sectional price and volatility ranks from flows."""
    f, r, v = map(rank, [flow,mom,vol])
    z = f.copy()
    for i, (a,b,c) in enumerate(zip(f.to_numpy(),r.to_numpy(),v.to_numpy())):
        good = np.isfinite(a+b+c)
        if good.sum() >= 3:
            x = np.stack([np.ones(good.sum()),b[good],c[good]],axis=1)
            z.iloc[i, np.flatnonzero(good)] = a[good] - x @ np.linalg.lstsq(x,a[good],rcond=None)[0]
    # Same eligible count for all ranks on a date. Average ranks are exact half-integers.
    # Divide only after addition/subtraction so mathematical ties stay exact.
    fr,rr,sr=(x.rank(axis=1) for x in (flow,mom,streak))
    count=flow.count(axis=1).replace(0,np.nan)
    def pct(x):
        return x.div(count,axis=0)
    return dict(momentum=r,reversal=-r,lowvol=-v,create=f,redeem=-f,
                net_create=z,net_redeem=-z,persistent=pct(-sr-fr),stable=-rank(flow.abs()),
                strong_out=pct(rr-fr),strong_in=pct(rr+fr),weak_out=pct(-rr-fr),weak_in=pct(fr-rr))


def target_weights(p, top=4, allowed=None):
    ok,f,r,v,s = factors(p)
    if allowed is not None:
        ok.loc[:,~ok.columns.isin(allowed)] = False
    a = scores(*(x.where(ok) for x in (f,r,v,s)))
    count = ok.sum(axis=1)
    assert (count.loc['2020-01-01':] >= top).all()
    out = [ok.div(count.replace(0,1),axis=0).to_numpy(float)]
    for k in KEYS[1:]:
        mask = a[k].rank(axis=1, method='first', ascending=False) <= top
        out.append(mask.div(top).to_numpy())
    return np.stack(out,axis=1)


def rebalance(hold, cash, weights, gap, fee):
    """Dollar holdings marked at this open. Pro rata buy scaling, no leverage, no look-ahead fills."""
    total = cash + hold.sum(axis=1)
    change = total[:,None]*weights - hold
    can_buy, can_sell = gap < .095, gap > -.095
    sell = np.where(can_sell,(-change).clip(min=0),0.)
    buy = np.where(can_buy,change.clip(min=0),0.)
    money = cash + sell.sum(axis=1)*(1-fee)
    need = buy.sum(axis=1)*(1+fee)
    buy *= np.minimum(1., money / np.maximum(need,1e-15))[:,None]
    cash = money - buy.sum(axis=1)*(1+fee)
    assert cash.min() > -1e-10
    blocked = ((~can_sell & (change < -1e-8)) | (~can_buy & (change > 1e-8))).sum(axis=1)
    turnover = (buy+sell).sum(axis=1)/total
    return hold + buy - sell, np.maximum(0.,cash), turnover, blocked


def simulate(p, targets, delay=2, fee=.001):
    dates = p['open'].index
    start = dates.searchsorted('2020-01-01')
    stop = len(dates)-1
    # Unquoted instruments marked at last close until the next auction.
    mark = p['open'].fillna(p['close'].ffill()).to_numpy()
    gap = p['gap'].to_numpy()
    assert targets.shape[0] == len(dates) and delay >= 1
    k, n = targets.shape[1:]
    cash, hold = np.ones((5,k)), np.zeros((5,k,n))
    nav, phases = [np.ones(k)], [cash.copy()]
    turns, blocks = [], []
    for t in range(start+1, stop+1):
        if t >= start+delay and t <= stop-5:
            signal = t-delay
            leg = (signal-start)%5
            w = targets[signal]
            assert np.allclose(w.sum(axis=1),1.)
            amounts = hold.sum(axis=2)+cash
            share = amounts[leg]/amounts.sum(axis=0)
            hold[leg],cash[leg],u,b = rebalance(hold[leg],cash[leg],w,gap[t],fee)
            turns.append(u*share)
            blocks.append(b)
        if t == stop:
            amounts = hold.sum(axis=2)+cash
            h,c,u,b = rebalance(hold.reshape(-1,n),cash.ravel(),np.zeros((5*k,n)),gap[t],fee)
            hold,cash = h.reshape(5,k,n),c.reshape(5,k)
            assert np.max(hold) < 1e-9, "end not tradable"
            turns.append((u.reshape(5,k)*amounts).sum(axis=0)/amounts.sum(axis=0))
            blocks.append(b.reshape(5,k).sum(axis=0))
        phases.append(cash + hold.sum(axis=2))
        nav.append(phases[-1].mean(axis=0))
        if t < stop:
            rel = mark[t+1]/mark[t]
            assert np.isfinite(rel[(hold>0).any(axis=(0,1))]).all()
            hold *= np.nan_to_num(rel,nan=1.)[None,None,:]
    series = pd.DataFrame(nav, index=pd.to_datetime(dates[start:]), columns=KEYS)
    return series, phases[-1], np.sum(turns,axis=0), np.sum(blocks,axis=0)


def inference(diff, length=25, draws=9999):
    """One-sided circular bootstrap, centered under H0. Full 25-day blocks plus exact tail."""
    x = np.asarray(diff)
    n = len(x)
    m = x.mean()
    v = x-m
    s = v@v + 2*sum((1-j/length)*(v[j:]@v[:-j]) for j in range(1,length))
    rng = np.random.default_rng(164)
    cs = np.r_[0.,np.cumsum(np.r_[v,v[:length]])]
    lengths = np.minimum(length,n-np.arange(0,n,length))
    idx = rng.integers(n,size=(draws,len(lengths)))
    sim = (cs[idx+lengths]-cs[idx]).sum(axis=1)/n
    return dict(t=float(m*n/np.sqrt(max(s,1e-16))),p=float((1+(sim>=m).sum())/(draws+1)),
                annual_log_gap=252*m,interval=list((m + np.quantile(sim,[.025,.975]))*252))


def holm(p):
    keys = sorted(p, key=p.get)
    vals = [(len(keys)-i)*p[k] for i,k in enumerate(keys)]
    return dict(zip(keys,np.minimum(1.,np.maximum.accumulate(vals))))


def stats(sim):
    frame, legs, turns, blocks = sim
    years = (frame.index[-1]-frame.index[0]).days/365.25
    r = frame.pct_change().iloc[1:]
    annual = frame.groupby(frame.index.year).last()
    by_year = annual/annual.shift(1,fill_value=1.)-1
    ret = frame.iloc[-1]**(1/years)-1
    mdd = (frame/frame.cummax()-1).min()
    out = {}
    for i,k in enumerate(KEYS):
        out[k] = dict(cagr=ret[k], sharpe=r[k].mean()/r[k].std()*np.sqrt(252), maxdd=mdd[k],
                      annual_turnover=turns[i]/years, blocked=int(blocks[i]), yearly=by_year[k].to_dict(),
                      phases=list(legs[:,i]**(1/years)-1))
    return out


def evaluate(p):
    targets = target_weights(p)
    base = simulate(p,targets)
    nav = base[0]
    runs = dict(base=stats(base), free=stats(simulate(p,targets,fee=0)), double=stats(simulate(p,targets,fee=.002)),
                late=stats(simulate(p,targets,delay=3)), early=stats(simulate(p,targets,delay=1)),
                wider=stats(simulate(p,target_weights(p,top=6))))
    x = np.log(nav).diff().iloc[1:]
    res = {}
    for k in KEYS[1:]:
        targets_k = ['equal']+([PARENT[k]] if k in PARENT else [])
        tests = {ref:inference(x[k]-x[ref]) for ref in targets_k}
        row = runs['base'][k]
        gates = {}
        for ref in targets_k:
            other = runs['base'][ref]
            spread = x[k]-x[ref]
            years = spread.groupby(spread.index.year).sum()
            gates[ref] = dict(annual=row['cagr']-other['cagr'] >= .02, drawdown=row['maxdd'] >= other['maxdd']-.03,
                              t=tests[ref]['t']>=3, halves=years.loc[:2022].sum()>0 and years.loc[2023:].sum()>0,
                              no_best=years.sum()-years.max()>0,
                              phases=(np.array(row['phases'])>other['phases']).sum()>=4,
                              stress=all(runs[m][k]['cagr']>runs[m][ref]['cagr'] for m in ['double','late','wider']))
        res[k] = dict(tests=tests,gates=gates)
    for k,v in holm({k:max(t['p'] for t in a['tests'].values()) for k,a in res.items()}).items():
        res[k].update(holm=v, watch=bool(v<=.05 and all(all(g.values()) for g in res[k]['gates'].values())))
    return dict(stats=runs, comparisons=res),nav


def main():
    paths = [HERE/n for n in ['panel.py','rotation.py','PLAN.md']]
    subprocess.run(['git','ls-files','--error-unmatch',*paths],cwd=HERE,check=True)
    subprocess.run(['git','diff','--exit-code','HEAD','--',*paths],cwd=HERE,check=True)
    tag = subprocess.check_output(['git','log','-1','--format=%H','--',*paths],cwd=HERE,text=True).strip()
    out,nav = evaluate(load())
    out.update(tag=tag, hashes={x.name:hashlib.sha256(x.read_bytes()).hexdigest() for x in paths+[SHARES,QUOTES]})
    nav.to_csv(HERE/'nav.csv',float_format='%.10f')
    (HERE/'results.json').write_text(json.dumps(out, indent=2, allow_nan=False,
        default=lambda v: v.item())+'\n')


if __name__ == '__main__':
    main()
