"""L-178. Attribute a fixed trade's P&L to shared and unshared open intervals."""
from pathlib import Path
import sys
import json
import gzip
import pandas as pd
import numpy as np

HERE=Path(__file__).resolve().parent
BASE=HERE.parent/'short-term-breadth-2026-12-25'
sys.path.insert(0,str(BASE))
from study import CODES,read
from cn177 import RAW,prices,FEE


def components(bars,start,cut,end):
    """Same original quantity and cost basis. Cash distributions stay cash."""
    assert start<=cut<=end
    entry=bars[start].op
    def value(t):
        factor=1.
        cash=0.
        for i in range(start+1,t+1):
            factor*=bars[i].split
            cash+=factor*bars[i].cash
        return (factor*bars[t].op+cash)/entry
    v=value(cut)
    return v-1,value(end)-v


def pairs(frame):
    out=[]
    for group,x in frame.groupby('cluster'):
        if len(x)<2:
            continue
        first,second=x.iloc[0],x.iloc[1]
        out.append(dict(cluster=int(group),n=len(x),first=first.date,second=second.date,
                        gap=int(second.entry-first.entry),first_net=first.net,second_net=second.net,
                        change=second.net-first.net,shared=second.shared,extension=second.extension,
                        fees=second.fees))
    delta=np.array([r['change'] for r in out])
    sim=np.random.default_rng(178).choice(delta,(9999,len(out))).mean(axis=1)
    return dict(records=out,n=len(out),first=np.mean([r['first_net'] for r in out]),
                second=np.mean([r['second_net'] for r in out]),diff=delta.mean(),
                better=int((delta>0).sum()),median=np.median(delta),
                ci=np.quantile(sim,[.025,.975]).tolist(),
                shared=np.mean([r['shared'] for r in out]),extension=np.mean([r['extension'] for r in out]))


def attribution(bars,days,f,flags):
    rows=[]
    occupied=covered=-1
    cluster=0
    for t in np.flatnonzero(flags&f.filled):
        begin=t+1
        end=int(f.end.iloc[t])
        skipped=begin<=occupied
        if begin>covered:
            cluster+=1
        cut=max(begin,min(end,covered))
        edge=max(begin,min(end,occupied))
        g,h=components(bars,begin,cut,end)
        s,z=components(bars,begin,edge,end)
        gross=f.gross.iloc[t]
        assert abs(g+h-gross)<1e-12 and abs(s+z-gross)<1e-12
        rows.append(dict(date=days[t],buy=days[begin],sell=days[end],entry=begin,exit=end,
                         cluster=cluster,skipped=skipped,repeated=begin<=covered,
                         holding=end-begin,common=cut-begin,owner_common=edge-begin,
                         net=f.net.iloc[t],gross=gross,fees=gross-f.net.iloc[t],shared=g,extension=h,
                         owner_shared=s,owner_extension=z))
        if not skipped:
            occupied=end
        covered=max(covered,end)
    frame=pd.DataFrame(rows)
    skipped=frame[frame.skipped]
    second=frame.groupby('cluster').nth(1)
    assert len(second)==len(pairs(frame)['records'])
    def summarize(z):
        return dict(n=len(z),clusters=int(z.cluster.nunique()),net=z.net.mean(),median=z.net.median(),
                    fees=z.fees.mean(),gross=z.gross.mean(),shared=z.shared.mean(),extension=z.extension.mean(),
                    owner_shared=z.owner_shared.mean(),owner_extension=z.owner_extension.mean(),
                    touching=int((z.owner_common==0).sum()),days=int(z.holding.sum()),
                    same_owner=int(z.owner_common.sum()),same_all=int(z.common.sum()),
                    positive_extension=int((z.extension>0).sum()))
    summary=dict(all_filled=summarize(frame),single=summarize(frame[~frame.skipped]),
                 skipped=summarize(skipped),repeated=summarize(frame[frame.repeated]),
                 second=summarize(second),pair=pairs(frame),blocked=f.index[flags&~f.filled].strftime('%F').tolist())
    return frame,summary


def main():
    raw=json.load(gzip.open(RAW))
    days=[z[0] for z in raw['kline']['510300_fqt0'] if '2013-04-01'<=z[0]<='2023-09-28']
    triggers=read('states.csv.gz').query("panel=='cn'").D==1
    prior=json.loads((BASE/'audit.json').read_text())
    allrows=[]
    results={}
    for code in CODES:
        bars=prices(raw,code,days)
        if code=='159915':
            bars[days.index('2021-02-09')].op=None
        f=read(code+'.csv.gz')
        assert f.index.equals(triggers.index) and list(f.index.strftime('%F'))==days[:len(f)]
        frame,s=attribution(bars,days,f,triggers)
        verify=prior[code+'_D']['1']
        assert verify['skipped']==s['skipped']['n'] and verify['n']==s['single']['n']
        assert abs(verify['omitted_mean']-s['skipped']['net'])<1e-12
        allrows.append(frame.assign(code=code))
        results[code]=s
        print(code,s['skipped'],{k:v for k,v in s['pair'].items() if k!='records'})
    pd.concat(allrows).to_csv(HERE/'clusters.csv',index=False)
    (HERE/'overlap.json').write_text(json.dumps(results,indent=2,allow_nan=False)+'\n')


if __name__=='__main__':
    main()
