import sys; sys.dont_write_bytecode=True
sys.path.insert(0,"/Users/hassan/WorkSpace/workspace/gupiaoWS/BusinessWeb/docs/research/full-rebacktest-2026-12-22/alt")
from s6_cntiming import *
s,_=rsrs(); D=list(days[i0-1:])
def m(n,r):
    v=nav_of(r); pk=np.maximum.accumulate(v); t=int(np.argmin(v/pk)); p=int(np.argmax(v[:t+1])); print(n,'%.2f%%/%.2f%%'%(100*(v[-1]**(1/years(D[0],D[-1]))-1),100*mdd(v)),D[p],D[t])
m('次日开盘·现金1.5%',open_exec(s,0,.001,c15)[0]); m('次日开盘·定存',open_exec(s,0,.001,crule)[0]); m('次日收盘·现金1.5%',close_exec(s,1,.001,c15)[0]); m('次日收盘·定存',close_exec(s,1,.001,crule)[0]); m('当日收盘（不可执行）',close_exec(s,0,.001,crule)[0])
a=nav_of(open_exec(s,0,.001,crule)[0]); b=nav_of(close_exec(s,1,.001,crule)[0]); 
for y in ('2008','2009','2015','2016','2018'):
    i=[k for k,d in enumerate(D) if d[:4]==y]; print(y,'开盘 %.1f%% 收盘 %.1f%%'%(100*(a[i[-1]]/a[i[0]-1 if i[0] else 0]-1),100*(b[i[-1]]/b[i[0]-1 if i[0] else 0]-1)))
