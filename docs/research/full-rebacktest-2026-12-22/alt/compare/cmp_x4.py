import sys; sys.dont_write_bytecode=True
A="/Users/hassan/WorkSpace/workspace/gupiaoWS/BusinessWeb/docs/research/full-rebacktest-2026-12-22/alt"; sys.path.insert(0,A)
R_="/Users/hassan/WorkSpace/workspace/gupiaoWS/BusinessWeb/docs/research/"
import importlib.util, numpy as np, pandas as pd
def imp(n,p):
    s=importlib.util.spec_from_file_location(n,p); m=importlib.util.module_from_spec(s); s.loader.exec_module(m); return m
O=imp('rerun_cp',R_+'cn-select-frontier-2026-12-06/rerun_cp.py'); M,L,OD=O.M,O.L,O.D
import s1_cbond as S; from lib import *
D=S.D
stocks=O.load_stocks(); days=[str(d.date()) for d in OD.cal]; sig=np.full_like(M.SIGMA,np.nan); rk=[t for t,_ in L.PTS_M]
for j,c in enumerate(OD.codes):
    m=stocks.get(str(OD.lst.get(c,{}).get('CONVERT_STOCK_CODE') or ''))
    if m:
        sod=[m.get(d) for d in days]
        for i in rk: sig[i,j]=O.sigma_implied(i,j,sod)
M.SIGMA=sig; M._POOL_CACHE.clear()
oc=np.array(OD.codes); nc=np.array(D.codes); me=S.me
assert [days[t] for t in rk]==[D.dates[i] for i in me]
o2n={c:i for i,c in enumerate(nc)}; n2o={c:i for i,c in enumerate(oc)}
dts=D.dates[S.e0:]; C=D.cash_d[S.e0+1:]
def mine(sel): r=S.net([(i+1,np.array(s,int)) for i,s in zip(me,sel)])[0]; q=stats(dts,r,C); return f"{q['cagr']:.4%}/{q['mdd']:.3%}"
def old(sel): n,_=L.backtest([np.array(s,int) for s in sel]); q=L.stats(n); return f"{q['cagr']:.4f}/{q['mdd']:.3f}"
def rep(tag,osel,nsel):
    on=[[o2n[oc[j]] for j in s] for s in osel]; no=[[n2o[nc[j]] for j in s] for s in nsel]
    d=sum(len(set(a)-set(b)) for a,b in zip(on,nsel)); print(tag,'旧名单:旧引擎',old(osel),'我的引擎',mine(on),'| 我的名单:旧引擎',old(no),'我的引擎',mine(nsel),'| 不同券次',d,'/',sum(map(len,osel)),flush=True); return on
ELP={i:D.elig_post(i) for i in me}; EL={i:D.elig_pit(i) for i in me}
ox=[M.rule_mix(t) for t in rk]; nx=[S.mix_pick(i,ELP[i]) for i in me]; on=rep('X4 事后资格',ox,nx)
nxp=[S.mix_pick(i,EL[i]) for i in me]; rep('X4 当时资格',ox,nxp)
rep('C1 事后资格',[L.rule_c1(t) for t in rk],[S.doublelow(D,i,ELP[i]) for i in me]); rep('C2 事后资格',[L.rule_c2(t) for t in rk],[S.doublelow(D,i,ELP[i],filt=True) for i in me])
# 条款差异
bad=[]
for c in oc:
    t=S.T_.get(c); j=n2o[c]
    if t is None: continue
    if abs(t['R']-M.RED[j])>1e-9 or abs(t['K']-M.TRIG[j])>1e-9: bad.append((c,t['R'],M.RED[j],t['K'],M.TRIG[j]))
print('条款不同',len(bad), 'R 不同',sum(abs(b[1]-b[2])>1e-9 for b in bad),'K 不同',sum(b[3]!=b[4] for b in bad)); print(bad[:12])
# 只换条款
sv=(M.RED.copy(),M.TRIG.copy())
for c in oc:
    t=S.T_.get(c)
    if t: M.RED[n2o[c]]=t['R']
M._POOL_CACHE.clear(); a=[M.rule_mix(t) for t in rk]; print('旧代码只换赎回价', old(a))
for c in oc:
    t=S.T_.get(c)
    if t: M.TRIG[n2o[c]]=t['K']
M._POOL_CACHE.clear(); a=[M.rule_mix(t) for t in rk]; print('再换触发比例', old(a)); 
on=[[o2n[oc[j]] for j in s] for s in a]; print('剩余不同券次',sum(len(set(x)-set(y)) for x,y in zip(on,nx)))
for x,y,i in zip(on,nx,me):
    if set(x)!=set(y): print(D.dates[i],'旧多',[nc[k] for k in set(x)-set(y)],'我多',[nc[k] for k in set(y)-set(x)])
M.RED[:],M.TRIG[:]=sv
# 票息差异
cn=np.zeros_like(OD.cpn); 
for c in oc: cn[:,n2o[c]]=D.coup[np.searchsorted(D.dates,days),o2n[c]]
print('票息笔数 旧/我',(OD.cpn>0).sum(),(cn>0).sum(),'合计',OD.cpn.sum(),cn.sum()); q=np.argwhere((OD.cpn>0)!=(cn>0)); print([(days[a],oc[b],OD.cpn[a,b],cn[a,b],OD.lst[oc[b]]['EXPIRE_DATE'][:10],OD.lst[oc[b]]['VALUE_DATE'][:10]) for a,b in q[:8]])
