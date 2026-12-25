"""Post hoc funding check. Shares are multiples of 100. All currency in fen."""
from replay187 import CN,load,CNY,index,HOME,json,describe,date
from dataclasses import dataclass,field
import copy,gzip,csv,io
B='510300'
INITIAL=100000000

def market_data():
    src=load(CN)
    px={}
    actions={}
    for code in (B,'510500','512100'):
        px[code]={d:(round(o*1000),round(c*1000)) for d,o,c,*_ in src['kline'][code+'_fqt0']}
        actions[code]={x['ex']:(round(x['per10']*100),x['pay']) for x in src['fhsp'][code]['dividends']}
    return px,actions

def fee(value,bp):
    return (value*bp+5000)//10000

def sizing(cash,limit,bp):
    one=limit*10 # 100 units at one milliyuan each = 10 fen
    lots=cash*10000//(one*(10000+bp))
    if one*(lots+1)+fee(one*(lots+1),bp)<=cash:lots+=1
    assert one*lots+fee(one*lots,bp)<=cash
    return lots

@dataclass
class Book:
    code:str
    lots:int
    cash:int
    due:dict=field(default_factory=dict)

    def accrue(self,d,events):
        if self.code and d in events[self.code]:
            div,pay=events[self.code][d]
            self.due[pay]=self.due.get(pay,0)+div*self.lots*10
    def nav(self,px,d,idx):
        return self.cash+sum(self.due.values())+(self.lots*10*px[self.code][d][idx] if self.code else 0)

def replay(mkt,target,start,bp,active):
    px,events=mkt
    days=sorted(d for d in px[B] if d[:4]>=str(start) and d<='2026-11-27')
    init=px[B][days[0]][1]*10
    book=Book(B,INITIAL//init,INITIAL%init)
    switch={};records=[];episodes=[];daily=[]
    for holiday in CNY:
        if holiday[:4]<str(start):continue
        t=index(days,holiday)
        for j,k in enumerate([t,t+1,t+6,t+7]):switch[k]=j
        for d in days[t:t+8]:
            assert d in px[target]
    def order(a,c,buy,report=True):
        before=a.cash
        last=px[c][days[i-1]][1]-events[c].get(d,(0,None))[0]
        cap=(last*(11 if buy else 9)+5)//10
        price=px[c][d][0 if buy else 1]
        assert price>0 and (price<=cap if buy else price>=cap)
        if buy:
            assert a.code in (c,'')
            count=sizing(a.cash,cap,bp)
        else:
            assert a.code==c and a.lots
            count=a.lots
        nominal=count*price*10
        cost=fee(nominal,bp)
        a.cash+=( -nominal if buy else nominal)-cost
        a.lots+=count if buy else -count
        a.code=c if a.lots else ''
        assert a.cash>=0
        if report and count:
            records.append(dict(day=d,side='buy' if buy else 'sell',code=c,cap=cap,price=price,
                            at_limit=price==cap,shares=count*100,fee=cost,before=before,after=a.cash))
    peak=INITIAL
    worst=0
    same=None
    for i,d in enumerate(days):
        stage=switch.get(i)
        book.accrue(d,events)
        if same:same.accrue(d,events)
        if active and stage==0:
            same=copy.deepcopy(book)
            capital=book.nav(px,d,1)
            entry=d
            order(book,B,False)
        if active and stage==1:
            order(book,target,True)
            idle=book.cash/capital
        if active and stage==2:order(book,target,False)
        if stage==3:
            order(book,B,True)
            if same:
                order(same,B,True,False)
                value=book.nav(px,d,0)
                ref=same.nav(px,d,0)
                episodes.append(dict(start=entry,end=d,capital=capital,nav=value,ref=ref,
                                     net=(value-ref)/capital,idle=idle))
                same=None
        book.cash+=book.due.pop(d,0)
        if same:same.cash+=same.due.pop(d,0)
        assert all(x>d for x in book.due)
        nav=book.nav(px,d,1)
        peak=max(peak,nav)
        worst=min(worst,nav/peak-1)
        daily.append([d,nav,book.code,book.lots*100,book.cash,sum(book.due.values())])
    assert not book.due and same is None
    years=(date.fromisoformat(days[-1])-date.fromisoformat(days[0])).days/365.25
    z=dict(start=days[0],end=days[-1],nav=nav/100,cagr=(nav/INITIAL)**(1/years)-1,dd=worst,
        limit=sum(o['at_limit'] for o in records),fees=sum(o['fee'] for o in records)/100,orders=records)
    if active:
        assert len(episodes)*4==len(records)
        z.update(episodes=episodes,net=describe(a['net'] for a in episodes),idle=describe(a['idle'] for a in episodes))
    return z,daily

def main():
    data=market_data()
    result={}
    buf=io.StringIO()
    writer=csv.writer(buf,lineterminator='\n')
    writer.writerow(['case','day','nav_fen','fund','shares','cash_fen','due_fen'])
    for target,start in [('510500',2014),('512100',2017)]:
        for bp in (10,20):
            for active in [True,False]:
                key=f'{target}_{bp}_'+('active' if active else 'passive')
                z,daily=replay(data,target,start,bp,active)
                result[key]=z
                writer.writerows([key]+r for r in daily)
                print(key,round(z['cagr']*100,4),round(z['dd']*100,4),z['limit'],z.get('net'),z.get('idle',{}).get('mean'))
    (HOME/'daily.csv.gz').write_bytes(gzip.compress(buf.getvalue().encode(),mtime=0))
    (HOME/'execution.json').write_text(json.dumps(result,indent=2,allow_nan=False)+'\n')
if __name__=='__main__':main()
