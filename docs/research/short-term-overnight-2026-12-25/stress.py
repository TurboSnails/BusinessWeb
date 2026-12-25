"""Post-hoc falsification checks on the waiting discount, including unfavorable opening jumps."""
import json
import gzip
import numpy as np
import pandas as pd
from overnight import prices, CODES, QUOTES, HERE, assess


def stress(q):
    # A suspension extends the wait to the next available quote. No exclusions for bad gaps.
    rows=q.dropna(subset=['cl','op'])
    now=rows.overnight.iloc[1:]
    dates=now.index
    saving=1-now
    # 0.001 yuan per unit worse than opening print, converted to fraction of prior close.
    tick=(.001*rows.units/rows.cl.shift()).iloc[1:]
    slip=saving-.0003
    hard=slip-tick
    valid=rows.cash.eq(0) & rows.units.eq(1)
    def summarize(s):
        return assess(s.reindex(q.index).to_numpy(),q.index)
    limit=rows.buygap.iloc[1:]>=.095
    return dict(all=summarize(slip),tick_alone=summarize(saving-tick),tick=summarize(hard),tick_value=tick.mean(),
                positive_after_tick=(hard>0).mean(),positive_after_fee=(slip>0).mean(),
                no_actions=summarize(slip.where(valid)),high_opens=int(limit.sum()),
                best_gap=saving.max(),worst_gap=saving.min(),worst_day=str(saving.idxmin().date()),
                years={str(y):{'mean':v.mean(),'n':len(v)} for y,v in slip.groupby(dates.year)})


if __name__=='__main__':
    r=json.loads(gzip.decompress(QUOTES.read_bytes()))
    out={c:stress(prices(r,c)) for c in CODES}
    for c,a in out.items():
        print(c,[(k,round(a[k]['mean']*1e4,2),round(a[k]['t'],2)) for k in ['all','tick','no_actions']],
              round(a['positive_after_fee'],3),a['high_opens'],round(a['worst_gap']*100,2))
    (HERE/'stress.json').write_text(json.dumps(out,indent=2,allow_nan=False)+'\n')
