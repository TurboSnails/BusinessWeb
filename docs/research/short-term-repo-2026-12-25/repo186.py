"""L-186. All quote inputs are thousandths of one annual percentage point.
Keep monetary amounts in cents until reporting. Do not assume executable VWAPs.
"""
import sys
from datetime import date,timedelta
from bisect import bisect_left
from decimal import Decimal
from download186 import HERE, CODES, FROM, END, gzip, json
import pandas as pd
import numpy as np
ROOT=HERE.parents[2]
sys.path[:0]=[str(ROOT/'research-py'),str(HERE.parent/'short-term-theme-2026-12-23')]
from engine import boot
LAST=date(2026,12,10)
ETF=HERE.parent/'etf-adjust-audit-2026-11-30/inputs-raw.json.gz'
SCENES={'open':('em',0,0),'close':('em',1,0),'low':('em',3,0),
        'shock':('em',0,100),'sina':('sina',0,0),'qq':('qq',0,0)}
def rjson(f):
    return json.loads(gzip.decompress(f.read_bytes()))

def quotes(data):
    out={}
    for day,*vals in data['rows']:
        p=[Decimal(v)*1000 for v in vals[:4]]
        assert all(v==int(v) for v in p) and Decimal(vals[4])>0
        o,c,h,l=map(int,p)
        assert h>=max(o,c)>=min(o,c)>=l>=0,(day,p)
        d=date.fromisoformat(day)
        assert d not in out
        out[d]=(o,c,h,l)
    return out

def load():
    data=rjson(HERE/'rates.json.gz')
    data.update({'qq_'+k:v for k,v in rjson(HERE/'third.json.gz').items()})
    q={k:quotes(v) for k,v in data.items()}
    days=sorted(q['em_H1'])
    assert days[0].isoformat()==FROM and days[-1].isoformat()==END
    checks={}
    for key in CODES:
        primary=q['em_'+key]
        for src in ['sina','qq']:
            z=q[src+'_'+key]
            if src=='sina':assert sorted(z)==sorted(primary)==days
            common=sorted(set(primary)&set(z))
            diff=np.array([np.abs(np.subtract(z[d],primary[d])) for d in common])
            checks[src+'_'+key]=dict(common=len(common),different=(diff!=0).sum(axis=0).tolist(),
                        max_bp=(diff.max(axis=0)/10).tolist(),missing=len(set(days)-set(z)))
    etf=rjson(ETF)['kline']
    for k in ['510300','510500']:
        dates=[date.fromisoformat(x[0]) for x in etf[k+'_fqt0'] if x[0]>=FROM]
        assert dates==[d for d in days if d<=dates[-1]]
        checks[k]=[len(dates),str(dates[-1])]
    return days,q,checks

def settle(days,i,n):
    j=bisect_left(days,days[i]+timedelta(days=n))
    if j+1>=len(days):raise ValueError('need both maturity and transfer date')
    return j,(days[j+1]-days[i+1]).days

def cents(rate,span,n,units=1):
    assert n in (1,7) and rate>=0 and units>=0 and span>0
    # One 100,000 yuan lot at a quote of 1000 earns 1000 yuan for a full year.
    return (int(rate)*span*100*int(units)+182)//365-(100 if n==1 else 500)*int(units)

def selected(day,prev1,prev7):
    return dict(F=True,P=prev7>prev1,M=(day+timedelta(days=7)).month!=day.month)

def panel(days,q,market):
    rows=[]
    walk=1
    for i,d in enumerate(days):
        if i<1 or d>LAST:continue
        j,span=settle(days,i,7)
        durations=[settle(days,k,1)[1] for k in range(i,j)]
        assert sum(durations)==span
        prev=lambda n:q['em_'+market+str(n)][days[i-1]][1]
        row=dict(day=d,usable=days[j],withdraw=days[j+1],start=days[i+1],tenor_days=span,
                 rolls=j-i,chain=i==walk,prev1=prev(1),prev7=prev(7),**selected(d,prev(1),prev(7)))
        if i==walk:walk=j
        for name,(src,idx,shock) in SCENES.items():
            s=q[src+'_'+market+'1']
            b=q[src+'_'+market+'7']
            if d not in b or not all(x in s for x in days[i:j]):
                assert src=='qq'
                row[name+'_one']=row[name+'_seven']=row[name]=None
                continue
            a=sum(cents(s[days[k]][idx],u,1) for k,u in enumerate(durations,i))
            seven=cents(max(0,b[d][idx]-shock),span,7)
            row.update({name+'_one':a,name+'_seven':seven,name:seven-a})
        rows.append(row)
    z=pd.DataFrame(rows)
    for k in ('start','day','usable','withdraw'):z[k]=pd.to_datetime(z[k])
    return z

def nonoverlap(q):
    chain=q[q.chain]
    assert chain.usable.iloc[:-1].tolist()==chain.day.iloc[1:].tolist()
    assert (chain.withdraw.iloc[-1]-chain.start.iloc[0]).days==chain.tenor_days.sum()
    return chain

def account(chain,key):
    span=int(chain.tenor_days.sum())
    choice=chain[key] if key!='O' else pd.Series(False,index=chain.index)
    out=dict(start=str(chain.day.iloc[0].date()),end=str(chain.withdraw.iloc[-1].date()),
             count=len(chain),seven=int(choice.sum()),days=span,
             trades=int(np.where(choice,1,chain.rolls).sum()))
    for name in ['open','close','low','shock']:
        profit=chain[name+'_one']+chain[name].where(choice,0)
        extra=chain[name].where(choice,0).sum()/100
        income=int(profit.sum())/100
        out[name]=dict(net=income,increment=extra,annual=income/101000*365/span,
                       delta_bp=extra/101000*365/span*1e4)
    return out

def overnight(days,q,market,chain):
    rates=q['em_'+market+'1']
    events=[]
    for i in range(1,len(days)):
        if days[i]>=chain.usable.iloc[-1].date():break
        j,d=settle(days,i,1)
        o,c,h,l=rates[days[i]]
        events.append(dict(day=days[i],start=days[i+1],usable=days[j],withdraw=days[j+1],span=d,
                           open_rate=o,close_rate=c,low_rate=l,open=cents(o,d,1),close=cents(c,d,1),low=cents(l,d,1)))
    a=pd.DataFrame(events)
    out=dict(account=account(chain,'O'),n=len(a))
    for k in ['open','close','low']:
        assert abs(a[k].sum()/100-out['account'][k]['net'])<.0001
        out[k]=dict(loss=int((a[k]<0).sum()),median=a[k].median()/100,
            worst=a[k].min()/100,yearly=(a[k].groupby(pd.to_datetime(a.day).dt.year).sum()/100).to_dict())
    out['span']=a.groupby('span').size().to_dict()
    return out,a

def decide(z,k,cal,chain):
    use=z[z[k]].set_index('day')
    x=use.open/100
    s=boot(x,pd.Series(1.,index=x.index),cal,7)
    y=account(chain,k)
    check=dict(pre=x[x.index.year<=2021].mean(),post=x[x.index.year>=2022].mean(),
               no_top10=x.drop(x.nlargest(10).index).mean(),close=use.close.mean()/100,
               sina=use.sina.mean()/100,qq=use.qq.mean()/100)
    return dict(**s,**check,qq_n=int(use.qq.count()),win=(x>0).mean(),low=use.low.mean()/100,
        per_year=x.groupby(x.index.year).mean().to_dict(),account=y,
        screen=bool(len(x)>=100 and y['seven']>=30 and (s['t_hac'] or 0)>=2.5
                    and min(check.values())>0 and y['shock']['increment']>0))

def holm(rows):
    bound=0
    for i,k in enumerate(sorted(rows,key=lambda k:rows[k]['p_boot'] or 1.)):
        z=rows[k]
        bound=max(bound,min(1.,(z['p_boot'] or 1.)*(len(rows)-i)))
        z.update(holm=bound,watch=bool(z['screen'] and bound<=.05))

def write(d,name):
    d.to_csv(HERE/(name+'.csv.gz'),index=False,compression={'method':'gzip','mtime':0})

def main():
    days,q,checks=load()
    cal=pd.DatetimeIndex(days)
    print(checks,flush=True)
    tests,base,windows,overnights={},{},{},{}
    for v in 'HS':
        z=panel(days,q,v)
        chain=nonoverlap(z)
        b,overnights[v]=overnight(days,q,v,chain)
        base[v+'O']=b
        windows[v]=z
        for k in 'FPM':tests[v+k]=decide(z,k,cal,chain)
    holm(tests)
    for name,d in [('windows',windows),('overnight',overnights)]:
        write(pd.concat(d,names=['market','row']).reset_index(),name)
    result=dict(checks=checks,base=base,tests=tests)
    (HERE/'results.json').write_text(json.dumps(result,indent=2,allow_nan=False,default=float)+'\n')
    for k,a in tests.items():
        print(k,a['n_days'],a['mean'],a['t_hac'],a['holm'],a['account']['open']['delta_bp'],a['watch'])
if __name__=='__main__':main()
