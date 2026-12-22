import sys; sys.dont_write_bytecode=True
sys.path.insert(0,"/Users/hassan/WorkSpace/workspace/gupiaoWS/BusinessWeb/docs/research/full-rebacktest-2026-12-22/alt")
from s2_hk import *
for a,b in (('2023-10-31','2026-11-27'),):
    d,x,y=pair(Hx,Hx,a,b); q=stats(d,y,np.zeros(len(y))); print('恒指含息',a,b,q)
L=json.load(open(RES+'style-rotation-2026-11-28/confirm/results.json'))['markets']
for m,v in L.items(): print(m,{k:(round((1+x['cum'])**(12/35)-1,4),round(x['maxDd'],4)) for k,x in v.items()})
