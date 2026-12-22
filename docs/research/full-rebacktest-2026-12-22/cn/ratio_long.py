"""冻结后追加：牛熊比值换分母，长历史指数代理各时段的结果。"""
import sys, os, warnings; warnings.filterwarnings('ignore'); sys.path.insert(0,os.path.dirname(os.path.abspath(__file__)))
import broad as B
from lib import *
def bf(a,b): r=(a/b).dropna(); m=r.rolling(20).mean(); return (r>m)[m.notna()]
c15=ser(jload('etf-timing-confirm-2005-2026-11-28/inputs-clean.json')['series']['000015'])
D={'000922 价格':B.BULL,'H00922 全收益':bf(idx('H00300'),idx('H00922')),'510880 自复权 ÷H00300':bf(idx('H00300'),B.E('510880').P),'000015 价格(至2010)':bf(idx('000300'),c15)}
for codes,wins in ((['H00300','H00905','H00852'],[('2005-07-06','2010-12-31'),('2007-08-01','2010-12-31'),('2007-08-01','2012-12-31')]),(['H00300','H00905','H00852','399606'],[('2011-01-04','2017-12-31'),('2013-01-04','2017-12-31'),('2018-01-02','2026-11-27'),('2011-01-04','2026-11-27'),('2011-01-04','2019-12-31')])):
  for a,z in wins:
    d,p=window(B.CAL,a,z); fb=B.h300(d,p); cs=cash_leg(d,p,CASH); s=[]
    for nm,bl in D.items():
        if bl.index[-1]<pd.Timestamp(z)-pd.Timedelta(days=9) or bl.index[0]>pd.Timestamp(a): continue
        fs=[]
        for c in codes: x=idx(c); q=hold_state(x,bl); fs.append(sub_close(q.reindex(d).ffill().values.astype(float),(x/x.shift(1)).reindex(d).fillna(1).values-1,cs,.001,float(q[p])))
        m=cmp2(B.blend(fs)[0],fb,d,p); s.append(f"{nm}: {m['cagr']:.2%}/{m['mdd']:.2%}")
    print(len(codes),a,z,f"H300 {m['b_cagr']:.2%}/{m['b_mdd']:.2%} |",' | '.join(s))
