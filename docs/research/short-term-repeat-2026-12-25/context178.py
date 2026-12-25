"""Post-hoc descriptive attribution on the saved L-177 and L-179 event sets.
No new decision rules or inferential tests. In particular, future grouping is not tradable.
"""
import json
import pandas as pd
from pathlib import Path

HERE=Path(__file__).resolve().parent
OLD=HERE.parent/'short-term-breadth-2026-12-25'


def by_history(g):
    pos=g.D & g.prior
    other=g.C & g.prior
    def summ(mask):
        y=g[mask]
        valid=y[y.filled]
        return dict(n=len(y),filled=len(valid),net=y.net.mean(),filled_net=valid.net.mean())
    return dict(repeat=summ(pos),ordinary=summ(other),first=summ(g.D&~g.prior),
                paid_difference=g.loc[pos,'net'].mean()-g.loc[other,'net'].mean(),
                both_filled_gap=g.loc[pos&g.filled,'net'].mean()-g.loc[other&g.filled,'net'].mean())


def run():
    clusters=pd.read_csv(HERE/'clusters.csv',dtype={'code':str})
    jp=pd.read_csv(HERE/'jp_daily.csv.gz',dtype={'code':str})
    out={k:by_history(f) for k,f in jp.groupby('code')}
    states=pd.read_csv(OLD/'states.csv.gz').query("panel=='cn'").set_index('date')
    history=pd.read_csv(OLD/'cn.csv.gz',index_col='date',float_precision='round_trip')
    d=(history.n==1)&(history.l<history.j.map(history.l))
    assert (d.loc[states.index]==(states.D==1)).all()
    prior=d.shift(fill_value=False).rolling(5,min_periods=5).sum()>0
    for k,f in clusters.groupby('code'):
        z=pd.read_csv(OLD/(k+'.csv.gz'),index_col='date')
        assert z.index.equals(states.index)
        z['D']=states.D==1
        z['C']=states.D==-1
        z['prior']=prior.loc[z.index]
        initial=f.groupby('cluster').head(1)
        future=initial.cluster.isin(f[f.repeated].cluster)
        out[k]=by_history(z)
        out[k]['retrospective']=dict(clusters=len(initial),all_first=initial.net.mean(),again=int(future.sum()),
            later_repeats=initial.loc[future,'net'].mean(),no_repeats=initial.loc[~future,'net'].mean())
    (HERE/'context.json').write_text(json.dumps(out,indent=2,allow_nan=False)+'\n')


if __name__=='__main__':
    run()
