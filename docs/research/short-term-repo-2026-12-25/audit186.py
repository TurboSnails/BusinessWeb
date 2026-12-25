"""Post-result diagnostics only: reinvestment units, rate sources, and the fair comparison.
Read the written traces independently; use Decimal (not the integer payoff routine)."""
import csv,gzip,json
from decimal import Decimal as D, ROUND_HALF_UP
from datetime import date
from collections import Counter,defaultdict
from statistics import mean
from pathlib import Path
HERE=Path(__file__).resolve().parent

def read(name):
    with gzip.open(HERE/(name+'.csv.gz'),'rt') as f:return list(csv.DictReader(f))

def get(name):
    return json.loads(gzip.decompress((HERE/(name+'.json.gz')).read_bytes()))
def quote(source):
    return {d:[D(v) for v in values[:4]] for d,*values in source['rows']}
def pay(size,rate,days,term=1):
    earned=(D(size)*rate*days/365/100).quantize(D('0.01'),rounding=ROUND_HALF_UP)
    fee=D(size)*D('0.00001')*(1 if term==1 else 5)
    return earned-fee

def overlay(records,rate,market):
    checks=defaultdict(list)
    for r in records:
        d=r['day']
        span=int(r['span'])
        free=D(r['free'])-D(r['buy'])
        base=100000
        lot=1000 if market=='S' or d>='2022-05-16' else base
        for key,quantum,reserve in [('fixed',base,100),('dated',lot,100),('equal_buffer',base,0)]:
            # Last case has a separate 100 yuan operational buffer for both portfolios.
            amount=int((free-reserve)//quantum)*quantum
            passive=(1000000-reserve)//quantum*quantum
            assert amount>=0
            z=pay(amount,rate[d][1],span)
            other=pay(passive,rate[d][1],span)
            if key=='fixed':
                assert z*100==D(r['close']) and other*100==D(r['passive'])
            checks[key].append((z,other))
    return {key:dict(net=float(sum(a for a,b in rows)),passive=float(sum(b for a,b in rows)),
                     diff=float(sum(a-b for a,b in rows))) for key,rows in checks.items()}

def cross(qs,market,days):
    # Rerun P from each source's own previous closing rates; same settlement calendar.
    # Do not fill missing quotes using other venues or future observations.
    out={}
    for src,z in qs.items():
        pick=defaultdict(list)
        chosen=[]
        eligible=set()
        one,seven=z[market+'1'],z[market+'7']
        for i,t in enumerate(days[1:],1):
            if t>'2026-12-10':break
            prior=days[i-1]
            boundary=date.fromisoformat(t).toordinal()+7
            j=i+1
            while date.fromisoformat(days[j]).toordinal()<boundary:j+=1
            if prior not in one or prior not in seven or t not in seven or any(d not in one for d in days[i:j]):continue
            eligible.add(t)
            if one[prior][1]>=seven[prior][1]:continue
            span=lambda a,b:(date.fromisoformat(days[b])-date.fromisoformat(days[a])).days
            diff=pay(100000,seven[t][0],span(i+1,j+1),7)
            diff-=sum(pay(100000,one[days[k]][0],span(k+1,k+2)) for k in range(i,j))
            chosen.append(t)
            pick['early' if t<'2022' else 'recent'].append(diff)
        if src=='em':baseline=set(chosen)
        out[src]=dict(n=len(chosen),changed=len(set(chosen)^(baseline&eligible)),mean=float(mean(pick['early']+pick['recent'])),
                      early=float(mean(pick['early'])),recent=float(mean(pick['recent'])))
    return out

def main():
    z=get('rates')
    q={name:{key[3:] if name=='em' else key[5:]:quote(a) for key,a in z.items()
                if key.startswith(name+'_')} for name in ['em','sina']}
    q['qq']={k:quote(a) for k,a in get('third').items()}
    days=sorted(q['em']['H1'])
    result={'overlay':{},'rates':{},'native':{},'recent':{}}
    records=read('balances')
    tests=json.loads((HERE/'results.json').read_text())['tests']
    windows=read('windows')
    for s in 'HS':
        for name in ('earnings','all','volume'):
            k=s+'_'+name
            result['overlay'][k]=overlay([r for r in records if r['case']==k],q['em'][s+'1'],s)
        data=cross(q,s,days)
        assert abs(data['em']['mean']-tests[s+'P']['mean'])<1e-10
        result['native'][s]=data
        for key in (s+'1',s+'7'):
            primary,sina,qq=[q[v][key] for v in ['em','sina','qq']]
            result['rates'][key]=dict(qq_eq_em=sum(r[1]==primary[d][1] for d,r in qq.items()),
                qq_eq_sina=sum(r[1]==sina[d][1] for d,r in qq.items()),
                by_year=dict(Counter(d[:4] for d in days if abs(sina[d][1]-primary[d][1])>D('.02'))))
        ov=[r for r in read('overnight') if r['market']==s]
        for label,lo,hi in [('early','2017','2022'),('recent','2022','2027'),('last','2026','2027')]:
            f=[r for r in ov if lo<=r['day']<hi]
            nd=sum(int(r['span']) for r in f)
            result['recent'][s+label]={k:sum(int(r[k]) for r in f)*365/(101000*100*nd) for k in ('open','close','low')}
        # Every single rolling comparator checked against the one-day trace where the dates overlap.
        cash={r['day']:int(r['open']) for r in ov}
        for r in windows:
            if r['market']!=s:continue
            k=days.index(r['day'])
            run=days[k:days.index(r['usable'])]
            if all(d in cash for d in run):
                assert int(r['open_one'])==sum(cash[d] for d in run)
    (HERE/'audit.json').write_text(json.dumps(result,indent=2,allow_nan=False)+'\n')
    print(result['native'],result['recent'])
    for k,v in result['overlay'].items():
        print(k,*[round(v[s]['diff'],2) for s in ['fixed','dated','equal_buffer']])

if __name__=='__main__':main()
