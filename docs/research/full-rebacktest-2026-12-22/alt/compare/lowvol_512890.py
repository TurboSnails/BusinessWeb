import sys; sys.dont_write_bytecode=True
import json,gzip,re,pandas as pd,numpy as np,warnings; warnings.simplefilter('ignore')
D='/private/tmp/bwrb/alt/raw/f512890/'; R='/Users/hassan/WorkSpace/workspace/gupiaoWS/BusinessWeb/docs/research/'
q=json.load(gzip.open(R+'shibor-rotation-cn-2026-12-14/inputs.json.gz')); lv=pd.Series({a[0]:float(a[1]) for a in q['csi_H20269'] if a[0]<='2026-11-30'}).sort_index()
t=open(D+'pz.js',encoding='utf-8').read(); w=json.loads(re.search(r'Data_netWorthTrend\s*=\s*(\[.*?\]);',t).group(1))
d=[(str((pd.Timestamp(x['x'],unit='ms')+pd.Timedelta(hours=8)).date()),x['y'],x['equityReturn'],x.get('unitMoney')) for x in w]; d=[x for x in d if x[0]<='2026-11-27']
print('有拆分/分红标记',[x for x in d if x[3]]); nv=pd.Series({x[0]:x[1] for x in d}); f=pd.Series(1.0,index=nv.index); f[nv.index>='2021-10-22']=2.0
a=nv*f; print('拆分日前后净值',nv['2021-10-20':'2021-10-26'].to_dict()); r=a.pct_change(); i=lv.reindex(nv.index).ffill().pct_change(); x=(r-i)['2019-01-21':]
assert r['2019-01-21':].abs().max()<.12, r.abs().idxmax()
sz={}
for z in re.findall(r'<tr>(.*?)</tr>',open(D+'size.txt',encoding='utf-8').read(),re.S):
    c=[re.sub('<.*?>','',u) for u in re.findall(r'<t[dh].*?>(.*?)</t[dh]>',z,re.S)]
    if c[0][:2]=='20' and c[4]!='---': sz[c[0]]=float(c[4])
sz=pd.Series(sz).sort_index()
for y in range(2019,2027):
    y=str(y); g=x[x.index.str[:4]==y]; A=(1+r[g.index]).prod()-1; B=(1+i[g.index]).prod()-1; s=sz[[k for k in sz.index if k[:4]==y]].mean(); n=len(g)/244; ex=A-B+.0081*n
    pos=g.sort_values(ascending=False); print(y,'净值 %.1f%% 指数 %.1f%% 差 %+.2f；加回正常损耗后 %+.2f × 平均规模 %.2f 亿 = %+.0f 万元'%(100*A,100*B,100*(A-B),100*ex,s,ex*s*1e4),'| 偏度 %.1f 最好 10 天合计 %.1f 最差 10 天 %.1f 日差标准差 %.3f%%'%(g.skew(),100*pos[:10].sum(),100*pos[-10:].sum(),100*g.std()))
for s,e in (('2020-01-02','2021-12-31'),('2022-01-04','2026-11-27'),('2020-01-02','2026-11-27')):
    k=x[s:e].index; Y=(pd.Timestamp(k[-1])-pd.Timestamp(k[0])).days/365.25; A=(1+r[k]).prod()**(1/Y)-1; B=(1+i[k]).prod()**(1/Y)-1; print(s,e,'净值 %.2f 指数 %.2f 差 %+.2f'%(100*A,100*B,100*(A-B)))
b=x['2022-07-01':]; print('2023 起年度差',{y:round(100*((1+r[x.index[x.index.str[:4]==y]]).prod()-(1+i[x.index[x.index.str[:4]==y]]).prod()),2) for y in('2022','2023','2024','2025','2026')}, '期末规模',sz.iloc[-1])
print('若每年仍有 700 万元打新收益，占现规模 %.3f%%'%(700/ (sz.iloc[-1]*1e4)*100))
for y in range(2019,2024):
  for m in(6,12):
    T=open(D+f'h_{y}_{m}.txt',encoding='utf-8').read()
    for Q in re.split(r'<h4',T)[1:]:
        dd=re.search(r'(\d{4}-\d\d-\d\d)',Q); L=[[re.sub('<.*?>','',c) for c in re.findall(r'<td.*?>(.*?)</td>',u,re.S)] for u in re.findall(r'<tr>(.*?)</tr>',Q,re.S)]; L=[u for u in L if len(u)>5]
        if len(L)>20: 
            p=[(u[1],u[2],float(next(v for v in u if v.endswith('%')and v!='%')[:-1])) for u in L]; print(dd.group(1),'持股',len(p),'第 51 名以后',len(p)-50,'合计占净值 %.2f%%'%sum(v[2] for v in p[50:]),'其中科创/创业板',sum(v[0][:3]in('688','689','300','301')for v in p[50:]))
