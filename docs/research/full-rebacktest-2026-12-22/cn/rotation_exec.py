"""冻结后追加：L-092 实盘 ETF 版次日开盘与次日收盘成交的差，及前视检查。"""
import sys, os, warnings; warnings.filterwarnings('ignore'); sys.path.insert(0,os.path.dirname(os.path.abspath(__file__)))
import warnings; warnings.filterwarnings('ignore')
import broad as B, daily as D
from lib import *
P=D.l092_prices(); codes=D.ETF5; Q=pd.DataFrame({c:B.E(c).P.reindex(B.E(c).P.index.union(B.CAL)).ffill().reindex(B.CAL) for c in codes})
d,p=window(B.CAL,'2013-10-08','2026-11-27'); I=np.arange(len(d))
on=np.column_stack([B.E(c).on.reindex(d).fillna(1).values for c in codes]); idd=np.column_stack([B.E(c).id.reindex(d).fillna(1).values for c in codes])
def nav(S,mode,rng=None):
    h=S.shift(1).reindex(d).fillna(4).values.astype(int); q=np.r_[h[0],h[:-1]]; c=np.where(q!=h,.002,0)
    return on[I,q]*(1-c)*idd[I,h] if mode=='open' else (on*idd)[I,q]*(1-c)
def rep(n,S):
    o=[]
    for m in ('open','close'):
        s=stats(nav(S,m),d,p); o.append(f"{m} {s['cagr']:.2%}/{s['mdd']:.2%}")
    print(f'{n:34s}',' | '.join(o))
rep('全代理信号',D.sig_C1(P)[0]); rep('全 ETF 信号',D.sig_C1(Q)[0])
for j in range(4):
    Z=P.copy(); Z.iloc[:,j]=Q.iloc[:,j].values/ (Q.iloc[:,j].dropna().iloc[0]); Z=Z.where(Z.notna(),P); rep(f'代理，但 {P.columns[j]} 用 ETF 价',D.sig_C1(Z)[0])
print('\n各代理 d 日收益 与 ETF 的相关：同日 / ETF 次日隔夜 / ETF 次日全天 / ETF 前一日')
rp=P.pct_change(fill_method=None).reindex(d); rq=Q.pct_change(fill_method=None).reindex(d); ov=pd.DataFrame(on-1,d)
for j in range(5):
    a=rp.iloc[:,j]; print(P.columns[j], *(round(a.corr(x),3) for x in (rq.iloc[:,j],ov.iloc[:,j].shift(-1),rq.iloc[:,j].shift(-1),rq.iloc[:,j].shift(1))))
S=D.sig_C1(P)[0]; h=S.shift(1).reindex(d).values.astype(int); q=np.r_[h[0],h[:-1]]
sw=np.flatnonzero(h!=q); print('换仓次数',len(sw)); g=pd.DataFrame({'to':h[sw],'fr':q[sw],'id_to':[idd[t,h[t]]-1 for t in sw],'id_fr':[idd[t,q[t]]-1 for t in sw]},index=d[sw]); g['adv']=g.id_to-g.id_fr
print('换仓当天日内：新减旧 平均',g.adv.mean(),'累计',g.adv.sum(),' 按新资产',g.groupby('to').adv.agg(['mean','sum','size']).round(4).to_dict('index')); print(g.adv.nlargest(8))
