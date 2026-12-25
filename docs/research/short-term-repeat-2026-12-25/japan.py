"""L-179. TOPIX-17 NAV breadth with actual local ETF open trades."""
import json
import sys
import gzip
import hashlib
from bisect import bisect_right
import pandas as pd
import numpy as np
from fetch import HERE, OUT, SECTORS, TICKERS

OLD=HERE.parent/'short-term-shock-etf-2026-12-25'
sys.path.insert(0,str(OLD))
from shock import account,FEE

def read(k,kind='nav'):
    return json.load(gzip.open(OUT/f'{k}_{kind}.json.gz'))


def hashes():
    files=sorted(OUT.glob('*.json.gz'))+[HERE/'PLAN.md',HERE/'DATA.md',HERE/'japan.py',OLD/'shock.py']
    return {p.name:hashlib.sha256(p.read_bytes()).hexdigest() for p in files}


def panel():
    raw={k:pd.Series(read(k)['rows']) for k in SECTORS+TICKERS}
    assert all(raw[k].index.equals(raw['1617'].index) for k in SECTORS)
    df=pd.DataFrame(raw).dropna().sort_index().drop('2020-10-01')
    assert df.index.is_unique and (pd.to_datetime(df.index).weekday<5).all()
    assert df.index[-1]=='2026-11-27' and (df>0).all().all()
    return df


def signals(values):
    change=values.pct_change(fill_method=None).mean(axis=1,skipna=False)
    p=(1+change).cumprod()
    lows=(values<values.shift().rolling(20).min()*(1-1e-12)).sum(axis=1)
    j=p.shift().rolling(20).apply(lambda v:1+np.argmin(v[::-1]),raw=True)
    ix=np.arange(len(p))-j.fillna(0).astype(int)
    N=(p<p.iloc[ix].to_numpy()*(1-1e-12))&(np.arange(len(p))>=41)
    D=N&(lows<lows.iloc[ix].to_numpy())
    C=N&~D
    prior=D.shift(fill_value=False).rolling(5,min_periods=5).sum()>0
    return pd.DataFrame(dict(p=p,lows=lows,j=p.index[ix],N=N,D=D,C=C,prior=prior))


def market(k,df):
    raw=pd.DataFrame.from_dict(read(k,'quotes')['rows'],orient='index',
                              columns=['open','close','high','low','volume','vendor_adj'])
    actions=read(k,'actions')
    nav=pd.DataFrame.from_dict(actions['nav'],orient='index',columns=['nav','cash'])
    days=list(df.loc['2009':].index)
    assert not len(raw[(raw.volume>0)&~raw.index.isin(days)])
    z=raw.reindex(days).copy()
    scale=pd.Series(1.,index=days)
    if k=='1306':
        scale.loc[:'2014-12-31']=.1
        scale.loc['2026-03-30':'2026-03-31']=10
    else:
        scale.loc['2026-10-05':'2026-10-06']=100
    for h in ['open','close','low','high']:
        z[h]*=scale
    valid=(z.volume>0)&(z.close>0)
    z['live']=valid&(z.open>0)
    z['ok']=z.live&z.open.between(z.low,z.high)
    z['mark']=z.close.where(valid).ffill()
    ratio=z.close[valid]/nav.nav.reindex(days)[valid]
    assert ratio.between(.8,1.2).all() and z.mark.notna().all()
    z['cash']=0.
    for stamp,amount in nav.loc['2009':,'cash'].items():
        if amount>0:
            i=bisect_right(days,stamp)-(3 if stamp<'2019-07-16' else 2)
            z.loc[days[i],'cash']+=amount
    assert (z.cash>0).sum()==18
    assert z.loc[{'1306':'2025-07-09','1321':'2025-07-07'}[k],'cash']>0
    stats=dict(dates=len(z),absent=int(z.volume.isna().sum()),zero_price=int(((z.open==0)&valid).sum()),
               zero_volume=int((z.volume==0).sum()),unavailable=int((~z.live).sum()),
               range_errors=list(z.index[z.live&~z.ok]),min_ratio=ratio.min(),max_ratio=ratio.max(),
               negative_adj=int((z.vendor_adj<0).sum()),ex_dates=z.loc[z.cash>0,'cash'].to_dict())
    return z,stats


def execute(q,i,fee=FEE):
    if not q[i].live:
        return dict(end=i,net=0.,gross=0.,no_div=0.,marks=[],filled=False,ok=False,dividend=0.)
    entry=q[i].open
    cost=entry*(1+fee)
    marks=[q[i].mark/cost]
    cash=0.
    for j in range(i+1,len(q)):
        cash+=q[j].cash
        if j>=i+5 and q[j].live:
            ex=q[j].open
            val=ex*(1-fee)/cost
            net=val+cash/cost-1
            return dict(end=j,net=net,gross=(ex+cash)/entry-1,no_div=val-1,marks=marks+[1+net],
                        filled=True,ok=q[i].ok and q[j].ok,dividend=cash/entry)
        marks.append((q[j].mark+cash)/cost)
    raise ValueError('missing exit')


def evaluate(z,sg):
    q=list(z.itertuples())
    dates=list(z.index)
    f=sg.loc[dates[:-7]].copy()
    orders=[execute(q,i+1) for i in range(len(f))]
    later=[execute(q,i+2) for i in range(len(f))]
    for field in ['net','gross','no_div','ok','dividend','filled','end']:
        f[field]=[a[field] for a in orders]
    f['double']=[execute(q,i+1,FEE*2)['net'] for i in range(len(f))]
    f['late']=[a['net'] for a in later]
    f['late_gross']=[a['gross'] for a in later]
    out={}
    for key,treat,ctrl in [('D',f.D,f.C),('S',f.D&f.prior,f.D&~f.prior),('T',f.D&f.prior,f.C&f.prior)]:
        assert not (treat&ctrl).any()
        x=f[treat]
        y=f[ctrl]
        # Complete calendar, including ineligible days with zero influence.
        stats=contrast(f.net.to_numpy(),f.gross.to_numpy(),treat.to_numpy(),ctrl.to_numpy())
        ev=[(i+1,orders[i]) for i in np.flatnonzero(treat)]
        checked=x.loc[x.ok,'net'].mean()-y.loc[y.ok,'gross'].mean()
        stats.update(n=len(x),other=len(y),filled=int(x.filled.sum()),valid=int(x.ok.sum()),
            valid_control=int(y.ok.sum()),checked=checked,no_div=x.no_div.mean()-(y.gross-y.dividend).mean(),
            div_n=int((x.dividend>0).sum()),win=(x.net>0).mean(),double=x.double.mean()-y.gross.mean(),
            late=x.late.mean()-y.late_gross.mean(),skip10=x.net.sort_values().iloc[:-10].mean()-y.gross.mean(),
            early=x.loc[:'2017-12-31','net'].mean()-y.loc[:'2017-12-31','gross'].mean(),
            recent=x.loc['2018':,'net'].mean()-y.loc['2018':,'gross'].mean(),
            account=account(dates,ev,len(q)-2))
        out[key]=stats
    return f,out


def contrast(net,gross,x,y):
    if min(x.sum(),y.sum())<2:
        return dict(net=None,baseline=None,diff=None,t=None,p=1.)
    n=len(x)
    a=net[x].mean()
    b=gross[y].mean()
    u=x*(net-a)/x.sum()-y*(gross-b)/y.sum()
    var=u@u+2*sum((1-k/26)*(u[k:]@u[:-k]) for k in range(1,26))
    assert var>0
    start=np.random.default_rng(179).integers(n,size=(9999,(n+25)//26))
    stop=start+np.minimum(26,n-np.arange(start.shape[1])*26)
    def sums(vec):
        cum=np.r_[0,np.cumsum(np.r_[vec,vec[:26]])]
        return (cum[stop]-cum[start]).sum(axis=1)
    nx,ny=sums(x.astype(int)),sums(y.astype(int))
    keep=(nx>0)&(ny>0)
    samples=sums((net-a)*x)[keep]/nx[keep]-sums((gross-b)*y)[keep]/ny[keep]
    return dict(net=a,baseline=b,diff=a-b,t=(a-b)/np.sqrt(var),draws=len(samples),
                p=float((1+(samples>=a-b).sum())/(1+len(samples))))


def clean(x):
    if isinstance(x,dict):
        return {k:clean(v) for k,v in x.items()}
    return None if isinstance(x,float) and not np.isfinite(x) else x


def run():
    df=panel()
    sg=signals(df[SECTORS])
    rules={}
    data={}
    rows=[]
    for code in TICKERS:
        z,data[code]=market(code,df)
        f,r=evaluate(z,sg)
        rows.append(f.assign(code=code))
        rules.update({code+'_'+k:a for k,a in r.items()})
    adj=0.
    for i,(key,a) in enumerate(sorted(rules.items(),key=lambda pair:pair[1]['p'])):
        adj=min(1,max(adj,(len(rules)-i)*a['p']))
        a['holm']=adj
        a['watch']=bool(min(a['n'],a['other'])>=100 and a['diff']>=.0025 and a['net']>0 and
            a['t']>=3 and adj<=.05 and all(a[k]>0 for k in ['early','recent','double','late','skip10'])
            and a['account']['nav']>1)
        print(key,a['n'],a['other'],a['net'],a['diff'],a['t'],a['holm'],a['watch'])
    result=clean(dict(source=hashes(),start=f.index[0],last=f.index[-1],data=data,rules=rules))
    (HERE/'japan.json').write_text(json.dumps(result,indent=2,allow_nan=False)+'\n')
    pd.concat(rows).to_csv(HERE/'jp_daily.csv.gz',index_label='date',compression=dict(method='gzip',mtime=0))


if __name__=='__main__':
    run()
