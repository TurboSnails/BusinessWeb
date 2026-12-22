"""L-007 v2.2：原口径 10.32% 是毛收益、且期内每天免费调回目标权重。这里改成漂移权重 + 按实际交易收费。只读旧输入。"""
import json
from pathlib import Path
R=Path(__file__).resolve().parents[3]; ROOT=R.parents[1]
I=json.loads((R/'macro-significance-2026-11-25/inputs.json').read_text())
D=json.loads((ROOT/'data-raw/macro-posture-daily/spx-daily.json').read_text())['rows']
EQ=dict(zip(('offense','lean-offense','neutral','lean-defense','defense'),(1,.85,.7,.5,.3)))
ret={r[0]:r[1:] for r in I['returns']}; px={r[0]:r[1] for r in I['price']}
def add(m,k):
    y,a=map(int,m.split('-'));n=y*12+a-1+k;return f'{n//12}-{n%12+1:02d}'
dates=[r[0] for r in D];C=[r[1] for r in D];bm={}
for i,d in enumerate(dates): bm.setdefault(d[:7],[]).append(i)
P=[]
for r in I['tiers']:
    d,t=r[0],r[1]
    if not '1973-01'<=d<='2026-08': continue
    a,b=add(d,1),add(d,2);i0,i1=bm[a][2],bm[b][2]
    dv=lambda m:ret[m][0]-(px[m]/px[add(m,-1)]-1)
    n1=sum(x>i0 for x in bm[a])/len(bm[a]);n2=sum(x<=i1 for x in bm[b])/len(bm[b])
    P.append((EQ[t],i0,i1,(dv(a)*n1+dv(b)*n2)/(i1-i0),(ret[a][1]*n1+ret[b][1]*n2)/(i1-i0)))
def sim(mode,cost,fixed=None):
    v=1.;pk=1.;dd=0.;w=None;to=0
    for e,i0,i1,dv,c in P:
        tgt=fixed if fixed is not None else e
        if w is None: w=tgt
        elif (mode=='drift' and fixed!=1) or tgt!=w:
            t=abs(tgt-w);to+=t;v*=1-cost*t;w=tgt
        for j in range(i0+1,i1+1):
            s=C[j]/C[j-1]-1+dv;g=1+w*s+(1-w)*c;v*=g;pk=max(pk,v);dd=min(dd,v/pk-1)
            if mode=='drift': w=w*(1+s)/g
    y=(__import__('datetime').date.fromisoformat(dates[P[-1][2]])-__import__('datetime').date.fromisoformat(dates[P[0][1]])).days/365.25
    return dict(cagr=round((v**(1/y)-1)*100,3),mdd=round(dd*100,2),turn=round(to/y,2))
h=sim('fixed',0,1); print('持有',h)
for m,c in (('fixed',0),('fixed',.001),('drift',.001),('drift',.002)):
    s=sim(m,c);print(m,c,s,'Δ年化',round(s['cagr']-h['cagr'],3))
