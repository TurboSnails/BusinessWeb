import sys; sys.dont_write_bytecode=True
import json,gzip,pandas as pd,numpy as np
R='/Users/hassan/WorkSpace/workspace/gupiaoWS/BusinessWeb/docs/research/'
q=json.load(gzip.open(R+'shibor-rotation-cn-2026-12-14/inputs.json.gz')); r=json.load(gzip.open(R+'etf-adjust-audit-2026-11-30/inputs-raw.json.gz'))
S=lambda x:(lambda s:s[(s.index<='2026-11-30')&~s.index.isin(['2008-01-01','2012-01-01','2016-01-01','2020-01-01','2024-01-01','2018-06-18'])])(pd.Series({a[0]:float(a[1]) for a in x}).sort_index())
lv,hs,dv=S(q['csi_H20269']),S(q['csi_H00300']),S(q['csi_H00922'])
k=r['kline']['512890_fqt0']; print(type(k),str(k)[:200]); 
def st(a,s,e):
    x=a[(a.index<=e)]; x=x[x.index>=x[x.index<=s].index[-1]]; y=(pd.Timestamp(x.index[-1])-pd.Timestamp(x.index[0])).days/365.25; return 100*((x.iloc[-1]/x.iloc[0])**(1/y)-1),100*(x/x.cummax()-1).min()
for n,s,e in (('回填 2005-12-30 至 2013-12-19','2005-12-30','2013-12-19'),('发布后','2013-12-19','2026-11-30'),('发布后前半 至2020-06','2013-12-19','2020-06-30'),('发布后后半','2020-06-30','2026-11-30'),('发布后去 2021-02..2024-02 前','2013-12-19','2021-02-18'),('之后','2024-02-05','2026-11-30')):
    a,b,c=st(lv,s,e),st(hs,s,e),st(dv,s,e); print(n,'低波 %.2f/%.2f 300 %.2f/%.2f 红利 %.2f/%.2f'%(*a,*b,*c),'对300 %+.2f 对中证红利 %+.2f'%(a[0]-b[0],a[0]-c[0]))
m=lambda a:a.groupby(a.index.str[:7]).last()
L=pd.concat([m(lv),m(hs),m(dv)],axis=1).pct_change().dropna(); L.columns=['lv','hs','dv']
def nw(x,l=6):
    x=np.asarray(x); T=len(x); e=x-x.mean(); v=e@e/T
    for i in range(1,l+1): v+=2*(1-i/(l+1))*(e[i:]@e[:-i])/T
    return x.mean()/np.sqrt(v/T)
for n,a,b in (('回填','2006-01','2013-12'),('发布后','2014-01','2026-11')):
    z=L[a:b]; print(n,len(z),'月均超额对300 %.2f%% t %.2f；对中证红利 %.2f%% t %.2f'%(100*(z.lv-z.hs).mean(),nw(z.lv-z.hs),100*(z.lv-z.dv).mean(),nw(z.lv-z.dv)),'跟踪波动对红利 %.1f%%'%(100*(z.lv-z.dv).std()*12**.5))
    be=np.polyfit(z.hs,z.lv,1); print('   beta %.2f alpha/月 %.2f%%'%(be[0],100*be[1]))
z=(L.lv-L.dv); a,b=z['2006-01':'2013-12'],z['2014-01':'2026-11']; print('两段均值差 t',(a.mean()-b.mean())/np.sqrt(a.var()/len(a)+b.var()/len(b)))
y=lambda a:a.groupby(a.index.str[:4]).last().pct_change(); print((100*pd.concat([y(lv)-y(hs),y(lv)-y(dv)],axis=1)).round(1).T.to_string())
