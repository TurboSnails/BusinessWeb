"""L-158 主实现。腿净值由 legs.py 生成到 /private/tmp/bwrb/legs（含 AQR 数据，不入库）。"""
import json, numpy as np, pandas as pd
from pathlib import Path
D=Path('/private/tmp/bwrb/legs'); END=pd.Timestamp('2026-11-27'); H=Path(__file__).resolve().parent
L=pd.read_csv(D/'legs.csv',index_col=0,parse_dates=True)
K=['标普','规则③','管理期货','转债双低','红利低波','规则④','国债','黄金']
W={'P0':[40,40,0,10,5,5,0,0],'D1':[65,0,15,10,5,5,0,0],'D2':[40,30,10,10,5,5,0,0],'D3':[70,0,10,10,5,5,0,0],'D4':[35,35,0,10,15,5,0,0],'D5':[35,35,0,10,10,5,5,0],'D6':[40,35,0,10,5,0,5,5],'D7':[40,40,0,10,10,0,0,0],'D8':[45,45,0,0,10,0,0,0]}
W={k:dict(zip(K,np.array(v)/100)) for k,v in W.items()}; assert all(abs(sum(w.values())-1)<1e-9 for w in W.values())
MK={'标普':'标普','规则③':'标普','管理期货':'标普','转债双低':'中证转债','红利低波':'沪深300','规则④':'沪深300','国债':'国债','黄金':'黄金'}
WIN=['2005-12-30','2009-12-31','2015-12-31','2019-12-31']; J=WIN[2:]; ST=[L.index[L.index<=f'{y-1}-12-31'][-1] for y in range(2006,2023)]
def merge(w,m): o={}; [o.__setitem__(m.get(k,k),o.get(m.get(k,k),0)+v) for k,v in w.items() if v]; return o
def nav(w,a,b=END,month=1,cost=.001,S=L):
    w={k:v for k,v in w.items() if v}; X=S[list(w)].loc[a:b]; r=X.pct_change().fillna(0).values; t=np.array(list(w.values())); h=t.copy(); o=np.empty(len(X)); ix=X.index; last=ix[0].year if ix[0].month>=month else ix[0].year-1
    for i in range(len(ix)):
        h=h*(1+r[i]); y=ix[i].year if ix[i].month>=month else ix[i].year-1
        if y!=last: n=h.sum(); n-=cost*np.abs(t*n-h).sum(); h=t*n; last=y
        o[i]=h.sum()
    return pd.Series(o,ix)
def st(n): y=(n.index[-1]-n.index[0]).days/365.25; return (n.iloc[-1]/n.iloc[0])**(1/y)*100-100,((n/n.cummax()).min()-1)*100
def df(x,b): return x[0]-b[0],b[1]-x[1]                    # 年化差、回撤加深
ok=lambda d:d[0]>d[1] and d[0]>=-1
def boot(a,b,n=2000,blk=126,seed=158):
    x=np.log(a/a.shift()).values[1:]; z=np.log(b/b.shift()).values[1:]; T=len(x); rng=np.random.default_rng(seed); q=(a.index[-1]-a.index[0]).days/365.25; c=[]
    for _ in range(n):
        i=(rng.integers(0,T,-(-T//blk))[:,None]+np.arange(blk)).ravel()[:T]%T
        f=lambda v:(lambda s:(np.exp(s[-1]/q)*100-100,(np.exp((s-np.maximum.accumulate(np.r_[0,s])[1:]).min())-1)*100))(np.cumsum(v[i])); d=df(f(x),f(z)); c.append(d[0]>d[1])
    return float(np.mean(c)*100)
cash={p:st(nav({'标普':p/100,'货币基金':1-p/100},WIN[0]))[1] for p in range(5,101,5)}
def judge12(w,S=L,month=1):
    R={}; m=merge(w,MK); g=lambda x,a:st(nav(x,a,S=S,month=month)); R['市场']={a:df(g(w,a),g(m,a)) for a in WIN}; R['起点过']=sum(ok(df(g(w,a),g(m,a))) for a in ST); p={k:v for k,v in W['P0'].items()}; R['P0']={a:df(g(w,a),g(p,a)) for a in WIN}
    R['c1']=all(ok(R['市场'][a]) for a in J) and R['起点过']>=15; R['c2']=all(R['P0'][a][0]>R['P0'][a][1] and R['P0'][a][0]>=-.3 for a in J); return R
S1=L.copy(); S1['管理期货']=L['管理期货压力']; S3=L.copy(); S3['规则④']=L['规则④_000922']
if __name__=='__main__':
    out={}; p08=st(nav(W['P0'],'2007-10-31','2009-12-31'))[1]
    for k,w in W.items():
        o=judge12(w); o['窗口']={a:st(nav(w,a)) for a in WIN}; o['固定基准差']={a:df(o['窗口'][a],st(nav({'标普':.8,'中证转债':.1,'沪深300':.1},a))) for a in WIN}; o['2008段']=st(nav(w,'2007-10-31','2009-12-31')); o['c3']=o['2008段'][1]>=p08-3
        q=min(cash,key=lambda p:(round(abs(cash[p]-o['窗口'][WIN[0]][1]),6),p)); o['现金对照']={'标普%':q,**{a:st(nav({'标普':q/100,'货币基金':1-q/100},a)) for a in WIN}}; o['c4']=all(o['窗口'][a][0]>=o['现金对照'][a][0] for a in J)
        s={'管期压力':judge12(w,S1),'2月再平衡':judge12(w,month=2),'④分母000922':judge12(w,S3)}; o['压力']={n:{'c1':x['c1'],'c2':x['c2'],'起点过':x['起点过'],'P0':x['P0'],'市场':x['市场']} for n,x in s.items()}; o['c5']=all(x['c1'] and x['c2'] for x in s.values())
        if k!='P0': o['自助%']={a:boot(nav(w,a),nav(W['P0'],a)) for a in (WIN[2],WIN[0])}; o['c6']=o['自助%'][WIN[2]]>=80
        o['急跌2020']=(lambda n:(n.iloc[-1]/n.iloc[0]-1)*100)(nav(w,'2020-02-19','2020-03-23')); o['2022年']=(lambda n:(n.iloc[-1]/n.iloc[0]-1)*100)(nav(w,'2021-12-31','2022-12-30'))
        h=dict(w); h['沪深300']=h.pop('红利低波'); o['红利换沪深300']={a:st(nav(h,a)) for a in WIN}
        F=L.copy(); y=np.exp(-.0075*(F.index-F.index[0]).days.values/365.25); F['标普']*=y; F['规则③']*=y; o['标普扣0.75']={a:st(nav(w,a,S=F)) for a in WIN}
        o['全过']=all(o.get(f'c{i}',True) for i in range(1,7)); out[k]=o
    js=json.loads(json.dumps(out,default=lambda x:x.item())); json.dump(js,open(H/'results.json','w'),ensure_ascii=False,indent=1)
    f=lambda t:'%6.2f/%6.1f'%tuple(t); g=lambda t:'%+.2f/%+.1f'%tuple(t)
    print('年化/回撤',WIN,'2008段'); [print(k,[f(o['窗口'][a]) for a in WIN],f(o['2008段']),'急跌2020 %.1f  2022 %.1f'%(o['急跌2020'],o['2022年'])) for k,o in out.items()]
    print('\n对 P0（年化差/回撤加深）'); [print(k,[g(o['P0'][a]) for a in WIN],'自助',{a[:4]:round(v) for a,v in o.get('自助%',{}).items()}) for k,o in out.items()]
    print('\n对同市场'); [print(k,[g(o['市场'][a]) for a in WIN],'起点',o['起点过'],'现金对照 标普%d%%'%o['现金对照']['标普%'],[f(o['现金对照'][a]) for a in WIN]) for k,o in out.items()]
    print('\n条件'); [print(k,{f'c{i}':o.get(f'c{i}') for i in range(1,7)},'全过' if o['全过'] and k!='P0' else '',{n:(x['c1'],x['c2'],x['起点过']) for n,x in o['压力'].items()}) for k,o in out.items()]
    print('\n红利换沪深300 / 标普扣0.75'); [print(k,[f(o['红利换沪深300'][a]) for a in WIN],[f(o['标普扣0.75'][a]) for a in WIN]) for k,o in out.items()]
