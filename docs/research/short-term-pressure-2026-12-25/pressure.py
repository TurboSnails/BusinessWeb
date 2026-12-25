"""L-174. A-share price shocks, recovery and relative volume."""
from pathlib import Path
import hashlib
import json
import sys

import numpy as np
import pandas as pd

HERE = Path(__file__).resolve().parent
BASE = HERE.parent / 'short-term-events-2026-12-25'
sys.path.insert(0, str(BASE))
from scan import Market, store, CUT, peer_mean, boot, holm, guard, OLD, ROOT

EVENTS = 'DGMIF'
MODES = ('all','high','low')
RULES = [e+'_'+mode for e in EVENTS for mode in MODES]
EPS = 1e-10
SOURCES = [HERE/'PLAN.md', HERE/'pressure.py', BASE/'scan.py', OLD/'engine.py']


def digest():
    return hashlib.sha256(b''.join(p.read_bytes() for p in SOURCES)).hexdigest()


def tape(m):
    cols = ['date','code','open','close','volume','low','is_suspended']
    df = pd.read_parquet(store.market_dir('cn')/'prices.parquet',columns=cols,
                         filters=[('date','>=',m.days[0]),('date','<',CUT)])
    i,j = m.days.get_indexer(df.date),m.codes.get_indexer(df.code)
    assert min(i.min(),j.min())>=0 and m.days[-1]<CUT
    vol = np.full(m.c.shape,np.nan)
    low = np.full_like(vol,np.nan)
    good = (df.volume>0)&(df.open>0)&(df.close>0)&~df.is_suspended.fillna(True).astype(bool)
    valid = good&(df.low>0)&(df.low<=df.open)&(df.low<=df.close)
    vol[i,j] = df.volume.where(good)
    low[i,j] = (df.low/df.close).where(valid)
    del df,good,valid,i,j
    return vol,low,pd.DataFrame(vol).rolling(20,min_periods=15).median().shift(1).to_numpy()


def masks(r,op,lo,industry,ratio):
    flat = np.abs(r)<=.01+EPS
    market = r.mean()<=-.02+EPS
    sector = peer_mean(industry,r,10)<=-.02+EPS
    events = dict(D=flat&(lo<=-.03+EPS),G=flat&(op<=-.02+EPS),
                  M=flat&market,I=flat&sector,F=(r<=-.03+EPS))
    hi,small = ratio>=1.5-EPS,ratio<=.75+EPS
    return events,dict(all=np.ones(len(r),bool),high=hi,low=small),~(hi|small),market


def avg(x):
    return float(np.mean(x)) if len(x) else np.nan


def day(m,t,idx,features):
    events,modes,ordinary,market = features
    g,n,s,st = m.legs(t,idx,t+6)
    lg,ln,_,lst = m.legs(t+1,idx,t+7)
    one,ten = (m.legs(t,idx,t+h+1)[1] for h in (1,10))
    assert np.isfinite(g+n+s+lg+ln+one+ten).all() and max(st.max(),lst.max())<3
    refs = {k:tuple(peer_mean(group[t,idx],x) for x in (g,n,lg))
            for k,group in [('A',m.group),('B',m.ind)]}
    ok = np.isfinite(refs['A'][0]+refs['B'][0])
    explore = m.explore[idx]
    for event,base in events.items():
        control = base&ok&ordinary
        for mode,mask in modes.items():
            raw = base&mask
            if not raw.any():
                continue
            use = raw&ok
            row = dict(key=event+'_'+mode,day=m.days[t],signals=raw.sum(),n=use.sum(),
                       raw_net=avg(n[raw]),panic=market,pool=avg(n),cn=0)
            if use.any():
                filled = use&(st!=1)
                row.update(gross=avg(g[use]),net=avg(n[use]),wins=(n[filled]>0).sum(),
                           no_buy=(use&(st==1)).sum(),stuck=(use&(st==2)).sum(),
                           loss=avg(np.where(st[use]==2,-1.,n[use])),stress=avg(s[use]),
                           late=avg(ln[use]),one=avg(one[use]),ten=avg(ten[use]))
                for k,(bg,bn,bl) in refs.items():
                    d = n-bg
                    row.update({k:avg(d[use]),k+'_paid':avg((n-bn)[use]),k+'_double':avg((s-bg)[use]),
                                k+'_late':avg((ln-bl)[use]),k+'_exp':avg(d[use&explore]),
                                k+'_val':avg(d[use&~explore])})
                if mode!='all' and control.sum()>=5:
                    assert not (use&control).any()
                    row.update(cn=use.sum(),normal=avg(n[control]),C=avg(n[use])-avg(n[control]))
            yield row


def collect(m):
    vol,low,med = tape(m)
    rows = []
    for t in np.flatnonzero((m.days>='2010-01-04')&(m.days<='2023-08-15')):
        idx = np.flatnonzero(m.pool[t]&np.isfinite(vol[t-1]+vol[t]+low[t]+med[t]))
        if not len(idx):
            continue
        prev = m.c[t-1,idx]
        r = m.c[t,idx]/prev-1
        assert np.isfinite(r).all()
        features = masks(r,m.o[t,idx]/prev-1,low[t,idx]*(1+r)-1,m.ind[t,idx],vol[t,idx]/med[t,idx])
        rows.extend(day(m,t,idx,features))
    return pd.DataFrame(rows).set_index('day')


def stats(z,cal):
    z = z.dropna()
    if not len(z):
        return dict(mean=None,n_days=0,p_boot=None,t_hac=None)
    b = boot(z,pd.Series(1.,index=z.index),cal,5)
    b.update(early=z[z.index.year<2017].mean(),recent=z[z.index.year>=2017].mean(),
             skip10=z.drop(z.nlargest(10).index).mean())
    return b


def summarize(key,raw,cal):
    f = raw[raw.n>0]
    a = dict(signals=int(raw.signals.sum()),n=int(f.n.sum()),days=len(f),raw_net=raw.raw_net.mean())
    if not len(f):
        return a|dict(p=1.,screen=False)
    a.update(coverage=a['n']/a['signals'],no_buy=int(f.no_buy.sum()),stuck=int(f.stuck.sum()),
             win=f.wins.sum()/max(1,a['n']-f.no_buy.sum()),
             **{k:f[k].mean() for k in ['gross','net','loss','stress','late','one','ten','pool']})
    a['annual'] = f[['gross','net','pool','A','B','C']].groupby(f.index.year).mean().to_dict('index')
    if key[0]=='I':
        quiet = f[~f.panic]
        a['nonpanic'] = dict(days=len(quiet),net=quiet.net.mean(),B=quiet.B.mean(),C=quiet.C.mean())
    ps = []
    passed = a['coverage']>=.8 and a['net']>0
    for k in ('AB' if key.endswith('_all') else 'ABC'):
        b = stats(f[k],cal)
        if k=='C':
            b['coverage'] = f.cn.sum()/a['n']
            passed = passed and b['coverage']>=.8
        else:
            b.update({j:f[k+'_'+j].mean() for j in ['paid','late','double','exp','val']})
            passed = passed and all(b[j]>0 for j in ['late','double','exp','val','skip10'])
        ps.append(b['p_boot'] if b['p_boot'] is not None else 1.)
        passed = passed and b['n_days']>=100 and b['mean']>=.0025 and (b['t_hac'] or 0)>=3 and b['early']>0 and b['recent']>0
        a[k] = b
    return a|dict(p=max(ps),screen=bool(passed))


def clean(x):
    if isinstance(x,dict):
        return {k:clean(v) for k,v in x.items()}
    return None if isinstance(x,float) and not np.isfinite(x) else x


def report(rows,cal):
    rules = {k:summarize(k,rows[rows.key==k],cal) for k in RULES}
    for k,p in holm({k:a['p'] for k,a in rules.items()}).items():
        rules[k].update(holm=float(p),watch=bool(rules[k]['screen'] and p<=.05))
    return clean(rules)


def run():
    m = Market()
    print('prices through',m.days[-1],flush=True)
    rows = collect(m)
    rows.to_csv(HERE/'daily.csv.gz',compression=dict(method='gzip',mtime=0))
    out = dict(source=digest(),last=str(m.days[m.last].date()),rules=report(rows,m.days))
    (HERE/'results.json').write_text(json.dumps(out,allow_nan=False,indent=2)+'\n')
    for k,a in out['rules'].items():
        print(k,a['days'],a.get('net'),a.get('C',{}).get('mean'),a['watch'])


if __name__=='__main__':
    run()
