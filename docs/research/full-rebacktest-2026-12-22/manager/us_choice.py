"""美股部分怎么选：持有、v2.2、R2、R2 与持有各半（每年再平衡）。1987-01 → 2026-11，日净值。R2 用 2021 年起换成实盘基金的版本。"""
import pandas as pd, numpy as np
from pathlib import Path
H=Path(__file__).resolve().parents[1]; S=Path('/private/tmp/bwrb/series')
rd=lambda p,c='strategy': pd.read_csv(p,parse_dates=['date']).set_index('date')[c]
r2=rd(S/'L-078_R2-live2021.csv'); d=pd.DataFrame({'持有标普':rd(S/'L-078_R2-live2021.csv','benchmark'),'v2.2':rd(H/'us/series/L-007_v2.2.csv'),'R1 只回补':rd(H/'us/series/L-078_R1-1973.csv'),'R2':r2,'均线100/70(对照)':rd(H/'us/series/L-027_MA10-100-70.csv')}).dropna()
r=d.pct_change().fillna(0)
def half(a,b):
    h=np.array([.5,.5]);y=r.index[0].year;o=[]
    for t,x in zip(r.index,r[[a,b]].values):
        h=h*(1+x)
        if t.year!=y: n=h.sum();n-=.001*np.abs(n/2-h).sum();h=np.full(2,n/2);y=t.year
        o.append(h.sum())
    return pd.Series(o,r.index)
d['一半持有一半R2']=half('持有标普','R2'); d=d/d.iloc[0]
def st(n): return (n.iloc[-1]/n.iloc[0])**(365.25/(n.index[-1]-n.index[0]).days)-1,(n/n.cummax()-1).min()
m=d.resample('ME').last()
for nm,(a,b) in {'全段':('1987','2026-11'),'1987–2009':('1987','2009'),'2010 起':('2010','2026-11'),'2008 段':('2007-10','2009-12'),'2000–2002':('2000-03','2002-12'),'2020 段':('2020-01','2020-12'),'2022 段':('2022','2022')}.items():
    print(nm); x=d.loc[a:b]; b0=st(x['持有标普'])
    for c in d: v=st(x[c]); print(f"   {c:14} {v[0]*100:6.2f} / {v[1]*100:6.2f}   差 {(v[0]-b0[0])*100:+.2f} / {(b0[1]-v[1])*100:+.2f}")
for y in (5,10):
    q=(m/m.shift(12*y))**(1/y)-1; q=q.dropna(); e=q.sub(q['持有标普'],axis=0)*100
    print(y,'年滚动：',{c:f"跑赢{(e[c]>0).mean()*100:.0f}% 中位{e[c].median():+.2f} 最差{e[c].min():+.2f} 自身最差年化{q[c].min()*100:.1f}" for c in d})
