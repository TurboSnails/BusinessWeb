"""从仓库根运行 research-py/.venv/bin/python -B <本文件>。"""
import json
import os
from pathlib import Path

import numpy as np

from market import Market,HERE,END
from measure import H,Summary
from short_rules import short_signals,use_s3,use_s5
from mid_rules import use_m1,m2_signals


def cells(m,stats,rule,signals):
    for part in ("explore","validate"):
        elig,labels = m.universe(part)
        zone = m.explore if part=="explore" else ~m.explore
        next_free = np.zeros(len(zone),int)
        for t in sorted(signals):
            j = np.asarray(signals[t],int)
            j = j[zone[j]]
            if rule=="M2":
                j = j[t>=next_free[j]]
            n = len(j)
            if not n:
                continue
            j = j[elig[t,j]]
            if not len(j) or t+1+H[rule]>=m.n:
                stats.count(rule,part,t,n)
                continue
            g,net,doub,fill = m.legs(t,j,H[rule])
            if rule=="M2":
                ex,_,_=m.settlement(t,j,H[rule])
                next_free[j[fill]] = ex[fill]
            # 只算当日信号涉及的格，和信号应用完全相同的成交函数。
            groups = labels[t,j]
            bench = np.full(len(j),np.nan)
            for cell in np.unique(groups[groups>=0]):
                peers = np.flatnonzero(elig[t] & (labels[t]==cell))
                gross = m.legs(t,peers,H[rule])[0]
                if np.isfinite(gross).sum()>=5:
                    bench[groups==cell] = np.nanmean(gross)
            stats.count(rule,part,t,n-len(j))
            if rule=="S2":
                for sector in np.unique(m.ind[t,j]):
                    use = m.ind[t,j]==sector
                    stats.add(rule,part,t,use.sum(),net[use],bench[use],doub[use],fill[use],group=int(sector))
            else:
                stats.add(rule,part,t,len(j),net,bench,doub,fill)


def main(m=None):
    m = Market() if m is None else m
    stats = Summary(m)
    s1,s2,s4,ice,windows,recovered = short_signals(m)
    for rule,sig in (("S1",s1),("S2",s2),("S4",s4),("M2",m2_signals(m))):
        cells(m,stats,rule,sig)
        print(rule,"done",flush=True)
    use_s3(m,ice,windows,recovered,stats)
    print("S3 done",flush=True)
    use_s5(m,stats)
    print("S5 done",flush=True)
    use_m1(m,stats)
    print("M1 done",flush=True)
    out = {"study":"L-159","last_price_date":str(END.date()),"return_units":"decimal",
           "results":{rule:{part:stats.result(rule,part) for part in ("explore","validate")} for rule in H}}
    p = HERE/"results.json"
    temp = p.with_suffix(".tmp")
    temp.write_text(json.dumps(out,indent=2,ensure_ascii=False,allow_nan=False)+"\n")
    os.replace(temp,p)


if __name__ == "__main__":
    main()
