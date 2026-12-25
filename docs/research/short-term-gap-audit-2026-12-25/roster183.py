from pathlib import Path
import sys
import json
import pandas as pd
import numpy as np

HERE=Path(__file__).resolve().parent
BASE=HERE.parent/'short-term-events-2026-12-25'
sys.path.insert(0,str(BASE))
from audit import gap
from scan import Market,store,CUT,ROOT,OLD,H,boot

def roster(m):
    x=gap(m)
    x=x[x.strict & (x.seen<=x.t+1)].copy()
    assert len(x)==1063 and x.announce_date.max()<CUT
    x['day']=m.days[x.t]
    x['buy']=m.days[x.t+1]
    x['exit']=m.days[x.t+H+1]
    return x[['code','report_period','value','announce_date','avail_date','day','buy','exit','t','j','source']].sort_values(['day','code']).reset_index(drop=True)

if __name__=='__main__':
    a=roster(Market())
    a.to_csv(HERE/'roster.csv',index=False)
    print(a.groupby(a.day.dt.year).size(),a.source.value_counts(),flush=True)
