import hashlib, numpy as np, pandas as pd
B='/Users/hassan/AndroidStudioProjects/WebWS/BusinessWeb/research-py/factor-data/cn/'
cols=['date','code','open','open_adj','close_adj','ref_close','limit_ratio','limit_up','is_suspended','is_st','mcap_float','amount','volume']
p=pd.read_parquet(B+'prices.parquet',columns=cols)
p=p[p.date<'2023-11-01']
p=p[p.code.map(lambda c:int(hashlib.sha256(c.encode()).hexdigest()[:8],16)/16**8<0.7)]
dates=np.sort(p.date.unique()).astype('datetime64[ns]'); T=len(dates)
codes=np.array(sorted(p.code.unique())); N=len(codes); cidx={c:i for i,c in enumerate(codes)}
di=np.searchsorted(dates,p.date.values.astype('datetime64[ns]')); ci=p.code.map(cidx).values
def W(col,fill=None,dt=float):
    a=np.full((T,N),np.nan if fill is None else fill,dtype=dt)
    v=p[col]
    v=v.astype(float).values if fill is None else v.fillna(bool(fill)).astype(bool).values
    a[di,ci]=v; return a
op=W('open');oa=W('open_adj');ca=W('close_adj');rc=W('ref_close');lr=W('limit_ratio')
amt=W('amount');vol=W('volume');mc=W('mcap_float')
susp=W('is_suspended',False,bool);st=W('is_st',False,bool);lu=W('limit_up',False,bool)
# NaN rows (no record) treated as suspended for trading
has=np.zeros((T,N),bool);has[di,ci]=True
cnt=np.cumsum(~np.isnan(ca),axis=0)
amtdf=pd.DataFrame(amt)
medprev=amtdf.shift(1).rolling(20,min_periods=10).median().values
elig=(cnt>=120)&~st&~susp&has&(vol>0)&(medprev>=3e6)&~np.isnan(mc)
mcm=np.where(elig,mc,np.nan)
q30=np.nanquantile(mcm,0.3,axis=1)
elig&=(mc>q30[:,None])
limup=np.round(rc*(1+lr),2); limdn=np.round(rc*(1-lr),2)
lrnan=np.isnan(lr)|np.isnan(rc)
buyable=has&~susp&(vol>0)&~np.isnan(oa)&~np.isnan(op)&~(~lrnan&(np.round(op,2)>=limup))
sellable=has&~susp&~np.isnan(oa)&~np.isnan(op)&~(~lrnan&(np.round(op,2)<=limdn))
CUT=np.datetime64('2023-10-01')
def stamp(d,side):
    d=np.datetime64(d,'D')
    if d>=np.datetime64('2008-09-19'):
        if side=='b': return 0.0
        return 0.001 if d<=np.datetime64('2023-08-27') else 0.0005
    if d>=np.datetime64('2007-05-30'): return 0.003 if d<=np.datetime64('2008-04-23') else 0.001
    return 0.001
dd=dates.astype('datetime64[D]')
stb=np.array([stamp(d,'b') for d in dd]);sts=np.array([stamp(d,'s') for d in dd])
def slip(m): return np.where(np.isnan(m),0.004,np.where(m>=1e9,0.0005,np.where(m>=2e8,0.001,np.where(m>=5e7,0.002,0.004))))
slp=slip(medprev)
def exit_index(H):
    """for entry day i (all codes): exit day index or -1"""
    ex=np.full((T,N),-1,int)
    for k in range(21):
        for i in range(T):
            j=i+H+k
            if j>=T: break
            m=(ex[i]<0)&sellable[j]
            ex[i][m]=j
    return ex
def run(events,H,name,use):
    ex=exit_index(H)
    # per-entry gross for all stocks
    I=np.arange(T)[:,None]
    exj=ex; valid=buyable&(exj>=0)
    exd=np.where(exj>=0,dd[np.clip(exj,0,T-1)],np.datetime64('2100-01-01'))
    valid&=exd<=CUT
    g=np.where(valid,oa[np.clip(exj,0,T-1),np.arange(N)[None,:]]/oa-1,np.nan)
    # events
    ev=events.copy()
    ev['t']=np.searchsorted(dates,ev.known.values.astype('datetime64[ns]'),side='right')-1
    ev=ev[ev.t>=0]
    ev['c']=ev.code.map(cidx);ev=ev.dropna(subset=['c']);ev['c']=ev.c.astype(int)
    n0=len(ev)
    ev=ev[elig[ev.t.values,ev.c.values]];n1=len(ev)
    t=ev.t.values;c=ev.c.values;e=t+1
    ok=e<T
    t,c,e=t[ok],c[ok],e[ok]
    bok=buyable[e,c]; n_unbuy=(~bok).sum()
    # buy ok but no sale / past cutoff
    gg=g[e,c]
    hasret=~np.isnan(gg)
    # control cells
    ctrl=np.full(len(t),np.nan)
    ret20=np.full((T,N),np.nan);ret20[20:]=ca[20:]/ca[:-20]-1
    cache={}
    for tt in np.unique(t):
        if tt+1>=T: continue
        m=np.where(elig[tt]&~np.isnan(ret20[tt]))[0]
        if len(m)<50: continue
        a=pd.qcut(pd.Series(mc[tt,m]).rank(method='first'),5,labels=False).values
        b=pd.qcut(pd.Series(ret20[tt,m]).rank(method='first'),5,labels=False).values
        cell=a*5+b; r=g[tt+1,m]
        s=pd.DataFrame({'cell':cell,'r':r}).dropna().groupby('cell').r.agg(['mean','count'])
        s.loc[s['count']<5,'mean']=np.nan
        cache[tt]=(dict(zip(m,cell)),s['mean'].to_dict())
    for k,(tt,cc) in enumerate(zip(t,c)):
        if tt in cache and cc in cache[tt][0]:
            ctrl[k]=cache[tt][1].get(cache[tt][0][cc],np.nan)
    sd=exj[e,c]; sdc=np.clip(sd,0,T-1)
    fb=0.00025+0.00001+stb[e]+slp[e,c]
    fs=0.00025+0.00001+sts[sdc]+slp[sdc,c]
    net=(1+gg)*(1-fb)*(1-fs)-1
    df=pd.DataFrame({'t':t,'g':gg,'net':net,'ctrl':ctrl}).dropna()
    df['exg']=df.g-df.ctrl;df['exn']=df.net-df.ctrl
    col={'net':'exn','gross':'exg'}[use]
    s=df.groupby('t')[col].mean().sort_index().values
    n=len(s);x=s-s.mean()
    v=(x*x).sum()/n
    for l in range(1,H+1):
        if l>=n:break
        v+=2*(1-l/(H+1))*(x[l:]*x[:-l]).sum()/n
    tv=s.mean()/np.sqrt(v/n)
    print(f"{name}: raw={n0} elig={n1} unbuyable={n_unbuy}({n_unbuy/len(t):.1%}) no_exit/ctrl-drop->n_trade={len(df)} (hasret={hasret.sum()})")
    print(f"  gross={df.g.mean():+.4%} ctrl={df.ctrl.mean():+.4%} net={df.net.mean():+.4%} ex_gross={df.exg.mean():+.4%} ex_net={df.exn.mean():+.4%} t({use})={tv:.2f}")
    return df
# H1
g=pd.read_parquet(B+'gdhs.parquet',columns=['code','end_date','ann_date','holders_chg_pct'])
g=g.sort_values(['code','end_date','ann_date']).drop_duplicates(['code','end_date'],keep='first')
g['pv']=g.groupby('code').holders_chg_pct.shift();g['pa']=g.groupby('code').ann_date.shift()
g=g[(g.holders_chg_pct<=-10)&(g.pv<0)&(g.pa<=g.ann_date)].dropna(subset=['ann_date'])
g['known']=g[['ann_date','end_date']].max(axis=1)
run(g[['code','known']],60,'H1','net')
l=pd.read_parquet(B+'lhb_inst.parquet')
l['three']=l.reason.fillna('').str.contains('三个交易日')
l['ab']=l.inst_net_buy_ratio.abs()
l=l.sort_values(['code','list_date','three','ab'],ascending=[True,True,True,False]).drop_duplicates(['code','list_date'])
l['known']=l.list_date
h2=l[(l.inst_net_buy_ratio>=5)&(l.n_buy_inst>=2)]
# limit_up filter applied after t: implement via wrapper
import types
def run_h2(h2):
    ev=h2[['code','known']].copy()
    t=np.searchsorted(dates,ev.known.values.astype('datetime64[ns]'),side='right')-1
    cc=ev.code.map(cidx)
    keep=(t>=0)&cc.notna().values
    ok=np.zeros(len(ev),bool)
    ok[keep]=~lu[t[keep],cc[keep].astype(int).values]
    return ev[ok]
run(run_h2(h2),5,'H2','net')
h3=l[(l.inst_net_buy_ratio<=-5)&(l.n_sell_inst>=2)]
run(h3[['code','known']],10,'H3','gross')
