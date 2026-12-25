"""Independent cash accounting on saved orders and raw daily NAV. Also split
relative log growth into switch windows and all remaining sessions."""
import csv,json,gzip,math
from collections import defaultdict
from decimal import Decimal as D,ROUND_HALF_UP
from statistics import mean
from datetime import date
from pathlib import Path
HOME=Path(__file__).resolve().parent
def read(file):
    with gzip.open(file,'rt') as f:return json.load(f,parse_float=D)

def quotes():
    src=read(HOME.parent/'etf-adjust-audit-2026-11-30/inputs-raw.json.gz')
    prices={}
    dist={}
    for c in ['510300','510500','512100']:
        prices[c]={t:[D(o),D(v)] for t,o,v,*_ in src['kline'][c+'_fqt0']}
        dist[c]={v['ex']:(D(v['per10'])/10,v['pay']) for v in src['fhsp'][c]['dividends']}
    return prices,dist

def validate(px,dist,key,book,rows):
    target,rate,mode=key.split('_')
    bp=D(rate)/10000
    first=rows[0]['day']
    qty=int(D(10000)//px['510300'][first][1])*100
    pos='510300'
    cash=D(1000000)-qty*px[pos][first][1]
    due=defaultdict(lambda:D(0))
    orders={x['day']:x for x in book['orders']}
    assert len(orders)==len(book['orders'])
    marked={}
    prev=None
    cents=D('.01')
    for row in rows:
        d=row['day']
        if pos and d in dist[pos]:
            dv,pay=dist[pos][d]
            due[pay]+=qty*dv
        def value(col):
            return cash+sum(due.values())+(px[pos][d][col]*qty if pos else 0)
        begin=value(1)
        op=value(0)
        if d in orders:
            x=orders[d]
            code=x['code']
            n=x['shares']
            assert n%100==0 and n>0 and cash*100==x['before']
            buy=x['side']=='buy'
            price=px[code][d][0 if buy else 1]
            assert price*1000==x['price']
            ref=px[code][prev][1]-dist[code].get(d,(D(0),None))[0]
            cap=(ref*(D('1.10') if buy else D('.90'))).quantize(D('.001'),rounding=ROUND_HALF_UP)
            assert cap*1000==x['cap']
            if buy:
                assert not pos or pos==code
                cost=lambda u:u*cap+(u*cap*bp).quantize(cents,rounding=ROUND_HALF_UP)
                assert cost(n)<=cash<cost(n+100)
                qty+=n
                pos=code
            else:
                assert pos==code and n==qty
                pos=''
                qty=0
            charge=(price*n*bp).quantize(cents,rounding=ROUND_HALF_UP)
            assert charge*100==x['fee']
            cash+=n*price*(-1 if buy else 1)-charge
            assert cash>=0 and cash*100==x['after']
            if buy:op=value(0)
        cash+=due.pop(d,0)
        assert value(1)*100==int(row['nav_fen']) and pos==row['fund'] and qty==int(row['shares'])
        assert cash*100==int(row['cash_fen']) and sum(due.values())*100==int(row['due_fen'])
        marked[d]=(float(begin),float(op),float(cash/op) if op else 0.)
        prev=d
    assert not due and float(value(1))==book['nav']
    return marked

def compare():
    data=json.loads((HOME/'execution.json').read_text())
    with gzip.open(HOME/'daily.csv.gz','rt') as f:daily=list(csv.DictReader(f))
    px,dist=quotes()
    path={}
    for key,book in data.items():
        rows=[r for r in daily if r['case']==key]
        path[key]=validate(px,dist,key,book,rows)
    out={}
    for key,book in data.items():
        if not key.endswith('_active'):continue
        a=path[key]
        other=key.replace('_active','_passive')
        b=path[other]
        years=(date.fromisoformat(book['end'])-date.fromisoformat(book['start'])).days/365.25
        contrib=[]
        for r in book['episodes']:
            x,y=r['start'],r['end']
            assert abs(a[x][0]*100-r['capital'])<.01 and abs(a[y][1]*100-r['nav'])<.01
            contrib.append(dict(day=x,log_ratio=math.log((a[y][1]/a[x][0])/(b[y][1]/b[x][0])),
                                cash_active=a[y][2],cash_passive=b[y][2]))
        total=math.log(book['nav']/data[other]['nav'])
        inside=sum(v['log_ratio'] for v in contrib)
        out[key]=dict(years=years,annual_log=total/years,window=inside/years,outside=(total-inside)/years,
            cash_active=mean(v['cash_active'] for v in contrib),cash_passive=mean(v['cash_passive'] for v in contrib),
            wins=sum(v['log_ratio']>0 for v in contrib),episodes=contrib)
    return out
if __name__=='__main__':
    z=compare()
    (HOME/'attribution.json').write_text(json.dumps(z,indent=2,allow_nan=False)+'\n')
    for k,r in z.items():print(k,{x:round(v,6) for x,v in r.items() if x!='episodes'})
