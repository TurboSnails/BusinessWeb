"""Rebuild primary event payoffs independently in decimal currency and replay portfolio drawdown.
Check the second feed with the same volume screen. Quantify clustering and choice of comparator."""
from twins188 import load,Market,PAIRS,write,panel,sequence,D,HERE,json
from collections import defaultdict
from statistics import mean

def audit(q,m,raw,code):
    book=sequence(q)

    capital=[1.,1.]
    high=[1.,1.]
    worst=[0.,0.]
    paths=[]
    out=[]
    info={}
    for c in PAIRS[code]:
        r=raw[c]
        quote={d:D(x) for d,o,x,*rest in r['rows']}
        div={v['ex']:D(str(v['per10']))/10 for v in r['actions']['dividends']}
        split={v['date']:D(v['ratio'].split(':')[1])/D(v['ratio'].split(':')[0]) for v in r['actions']['splits']}
        info[c]=(quote,div,split)
    for y in q:
        a,b=y['pick'],y['other']
        base=y['liquid']
        i=y['t']+1
        j=y['end']
        if not y['fill']:
            assert y['edge']==0
            out.append((0.,0.))
            continue
        assert not y['stuck']
        def path(c):
            price,div,split=info[c]
            tick=D(0) if c==base else D('.001')
            fee=D('.001')
            at=y['buy']
            unit=1/((price[at]+tick)*(1+fee))
            income=D(0);last=price[at]
            values=[]
            for d in m.days[i:j+1]:
                if d!=at:
                    income+=unit*div.get(d,0)
                    if d in price:
                        # Split is recorded on the last old-price date or during suspension.
                        for ex,ratio in split.items():
                            if prior<=ex<d:unit*=ratio
                if d in price:
                    last=price[d];prior=d
                values.append(float(income+unit*((last-tick)*(1-fee) if d==y['sell'] else last)))
            return values
        p,r=path(a),path(b)
        basepath=p if a==base else r
        assert abs(p[-1]-1-y['pick_ret'])<1e-12
        assert abs(basepath[-1]-1-y['liquid_ret'])<1e-12
        assert abs(p[-1]-basepath[-1]-y['edge'])<1e-12
        out.append((p[-1]-1,r[-1]-1))
        if not y['taken']:continue
        for k,z in enumerate([p,basepath]):
            for a0 in z:
                mark=a0*capital[k]
                high[k]=max(mark,high[k]);worst[k]=min(worst[k],mark/high[k]-1)
            capital[k]*=z[-1]
        paths.append(dict(start=y['buy'],end=y['sell'],selected=capital[0],reference=capital[1]))
    for a,k in zip(capital,['pick','liquid']):assert abs(a-book[k])<1e-12
    monthly=defaultdict(float)
    yearly=defaultdict(list)
    by_fund=defaultdict(list)
    alternatives={}
    for c in PAIRS[code]:
        alternatives[c]=mean(p-(p if y['pick']==c else r) for y,(p,r) in zip(q,out))
    for y in q:
        monthly[y['day'][:7]]+=y['edge']
        yearly[y['day'][:4]].append(y['edge'])
        by_fund[y['pick']].append(y['edge'])
    top=max(monthly,key=monthly.get)
    best=max(yearly,key=lambda k:sum(yearly[k]))
    stats=lambda a:{k:dict(n=len(v),mean=mean(v),total=sum(v)) for k,v in a.items()}
    return dict(drawdown=worst,paths=paths,by_year=stats(yearly),by_pick=stats(by_fund),
                best_month=top,drop_month=mean(y['edge'] for y in q if y['day'][:7]!=top),
                best_year=best,drop_year=mean(y['edge'] for y in q if y['day'][:4]!=best),
                versus_fixed=alternatives,swap_conditional=mean(y['swap'] for y in q if y['swap_ready']))

def main():
    raw=load('prices')
    m=Market(raw,load('mirror'))
    checks=m.checks
    data=load('events')
    primary=Market(raw)
    out={}
    for k,pair in PAIRS.items():
        rows=[a for a in data if a['pair']==k]
        auditdata=audit(rows,primary,raw,k)
        assert sequence(rows)==json.loads((HERE/'results.json').read_text())['tests'][k]['account']
        other=panel(m,k)
        ref={x['day']:x for x in other}
        common=[a for a in rows if a['day'] in ref and ref[a['day']]['pick']==a['pick']]
        gap=[abs(a['edge']-ref[a['day']]['edge']) for a in common]
        cross=dict(n=len(other),same=len(common),differ=sum(x>1e-10 for x in gap),max_error=max(gap),
                   primary=mean(a['edge'] for a in common),other=mean(ref[a['day']]['edge'] for a in common),
                   other_all=mean(x['edge'] for x in other))
        out[k]=dict(cross=cross,**auditdata)
        print(k,cross['n'],cross['same'],cross['differ'],round(cross['other_all']*1e4,3),[round(x*100,1) for x in auditdata['drawdown']],auditdata['best_month'],round(auditdata['drop_month']*1e4,3),auditdata['best_year'],round(auditdata['drop_year']*1e4,3),[round(a*1e4,2) for a in auditdata['versus_fixed'].values()])
    write('audit',dict(checks=checks,results=out))
if __name__=='__main__':main()
