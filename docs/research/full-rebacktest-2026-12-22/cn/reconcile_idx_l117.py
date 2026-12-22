"""冻结后追加：按旧口径逐字复现 L-056 15 指数与 L-117，并逐步拆出差异。"""
import sys, os, warnings; warnings.filterwarnings('ignore'); H=os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0,H)
import warnings; warnings.filterwarnings('ignore')
from lib import *
import broad as B, sizing as S
# 1) L-056 逐指数：从窗口首日收盘起算、空仓 0、死叉当日收盘卖
o=json.load(open(f'{RES}/etf-timing-confirm-2005-2026-11-28/results.json'))['main']['perIndex']; nx=json.load(open(f'{RES}/etf-timing-confirm-2005-2026-11-28/results.json'))['variants']['nextDaySell']
def one(c,a,z,mode):
    s=idx(c); d=B.CAL[(B.CAL>=a)&(B.CAL<=z)]; d,p=d[1:],d[0]; q=hold_state(s,B.BULL,mode=mode); q=q.pos if mode=='old' else q
    return stats(sub_close(q.reindex(d).values.astype(float),(s/s.shift(1)).reindex(d).values-1,np.zeros(len(d)),.001,float(q[p])),d,p), stats((s/s.shift(1)).reindex(d).values,d,p)
m=[0,0,0,0]
for c in IDX15:
    r,h=one(c,'2005-07-06','2010-12-31','old'); w=o[c]['W']; m[0]=max(m[0],abs(100*r['cagr']-w['rule']['annual'])); m[1]=max(m[1],abs(100*r['mdd']-w['rule']['dd'])); m[2]=max(m[2],abs(100*h['cagr']-w['hold']['annual']))
    r,h=one(c,'2005-07-06','2010-12-31','next'); m[3]=max(m[3],abs(100*r['cagr']-nx[c]['W']['annual']))
print('L-056 15 指数 旧口径：年化最大差 %.2e pp，回撤 %.2e，持有 %.2e；次日卖版本年化 %.2e'%tuple(m))
# 2) L-004/L-018 2011 起
v=json.load(open(f'{RES}/etf-volume-2026-11-25/results.json')); print('L-018 keys',list(v.keys())[:20])
D=A=P_=0
for c in IDX15:
    r,h=one(c,'2011-01-04','2026-11-13','old'); a=r['cagr']>=h['cagr']-.01; A+=a
print('2011 起至 2026-11-13，年化 ≥ 持有 −1pp 的个数',A)
# 3) L-117 拆解
ones=pd.DataFrame(1.0,S.fracs().index,['A','H'])
for nm,f in (('C1',S.fracs()),('B',ones)):
    print('L-117',nm,'SPEC 月度',{k:round(100*x,2) for k,x in S.monthly_spec('C1',f=f)[0].items()},'| 现金换 1.5%',{k:round(100*x,2) for k,x in S.monthly_spec('C1',f=f,cash_mode='x')[0].items()},end=' | ')
    F,X,TO,dates,prev,*_=S.run(f=f); s=stats(F,dates,prev); print('按日+次月首日成交 %.2f / 日 %.2f / 月末 %.2f'%(100*s['cagr'],100*s['mdd'],100*s['mdd_monthly']))
