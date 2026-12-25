"""Fetch nonoverlapping date ranges, never retain participant names or future returns."""
import datetime as dt
from pathlib import Path
from urllib.parse import urlencode
from urllib.request import Request,urlopen
import gzip,json,time,hashlib
from collections import Counter

HERE=Path(__file__).resolve().parent
FIELDS='TRADE_DATE,SECURITY_CODE,DEAL_PRICE,CLOSE_PRICE,PREMIUM_RATIO,BUYER_NAME,SELLER_NAME,DEAL_VOLUME,DEAL_AMT'
END=dt.date(2023,8,15)
START=dt.date(2010,1,4)
FILE=HERE/'blocks.json.gz'

def query(a,b,limit=5000):
    q=dict(reportName='RPT_DATA_BLOCKTRADE',columns=FIELDS,pageSize=limit,pageNumber=1,
        sortColumns='TRADE_DATE,SECURITY_CODE',sortTypes='1,1',
        filter=f"""(TRADE_DATE>='{a}')(TRADE_DATE<='{b}')(SECURITY_TYPE="EQA")""",source='WEB',client='WEB')
    url='https://datacenter-web.eastmoney.com/api/data/v1/get?'+urlencode(q)
    for n in range(4):
        try:
            time.sleep(.25+2*n)
            req=Request(url,headers={'User-Agent':'Mozilla/5.0','Referer':'https://data.eastmoney.com/'})
            raw=urlopen(req,timeout=40).read()
            obj=json.loads(raw)
            assert obj['success'],obj['message']
            return obj['result'],hashlib.sha256(raw).hexdigest()
        except Exception as e:
            print(a,b,repr(e)[:120],flush=True)
            if n==3:raise

def seat(v):
    return None if not v or v.strip() in ('','-','--') else int(v.strip()=='机构专用')

def collect(a,b):
    out,sha=query(a,b)
    if out['pages']>1:
        assert b>a
        m=a+dt.timedelta(days=(b-a).days//2)
        yield from collect(a,m)
        yield from collect(m+dt.timedelta(days=1),b)
        return
    rows=[]
    for r in out['data']:
        day,code,p,c,pct,buyer,seller,v,amt=[r[k] for k in FIELDS.split(',')]
        assert str(a)<=day[:10]<=str(b) and len(code)==6
        rows.append([day[:10],code,p,c,pct,seat(buyer),seat(seller),v,amt])
    assert len(rows)==out['count']
    yield dict(start=str(a),end=str(b),raw_sha256=sha,rows=rows)

def run():
    from tempfile import gettempdir
    cache=Path(gettempdir())/'l182blocks'
    cache.mkdir(exist_ok=True)
    total,_=query(START,END,1)
    blocks=[]
    for y in range(2010,2024):
        step=6 if y<2015 else 3 if y<2020 else 1
        for m in range(1,13,step):
            a=max(START,dt.date(y,m,1))
            if a>END:break
            b=min(END,dt.date(y+int(m+step>12),(m+step-1)%12+1,1)-dt.timedelta(days=1))
            path=cache/f'{a}-{b}.json'
            if not path.exists():
                path.write_text(json.dumps(list(collect(a,b))))
            blocks.extend(json.loads(path.read_text()))
        print(y,len(blocks),sum(len(x['rows']) for x in blocks),flush=True)
    assert sum(len(x['rows']) for x in blocks)==total['count']
    FILE.write_bytes(gzip.compress(json.dumps(dict(total=total['count'],blocks=blocks),separators=(',',':')).encode(),mtime=0))

if __name__=='__main__':run()
