"""L-180. Re-fetch only to audit upstream revisions. Backtest reads offline snapshots."""
import gzip
import json
import time
from datetime import datetime
from zoneinfo import ZoneInfo
from urllib.request import Request,urlopen
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import hashlib

HERE=Path(__file__).resolve().parent
DATA=HERE/'data'
MARKET={'TLT':'XNYS','IEF':'XNYS','SHY':'XNYS','IGLT.L':'XLON','IBGL.MI':'XMIL','511010':'XSHG','511260':'XSHG'}
INDEX={'XNYS':'SPY','XLON':'^FTSE','XMIL':'FTSEMIB.MI','XSHG':'000001.SS'}
def load(k):
    return json.load(gzip.open(DATA/(k+'.json.gz')))

def save(k,**fields):
    raw=json.dumps(fields,ensure_ascii=False,separators=(',',':'),allow_nan=False).encode()
    (DATA/(k+'.json.gz')).write_bytes(gzip.compress(raw,mtime=0))

def get(url):
    req=Request(url,headers={'User-Agent':'Mozilla/5.0','Referer':'https://quote.eastmoney.com/'})
    raw=urlopen(req,timeout=30).read()
    return json.loads(raw),hashlib.sha256(raw).hexdigest()

def yahoo(k,n):
    host=['query1','query2'][n%2]
    url=f'https://{host}.finance.yahoo.com/v8/finance/chart/{k.replace("^","%5E")}?period1=1009843200&period2=1796083200&interval=1d&events=div%2Csplit%2CcapitalGains'
    a,checksum=get(url)
    data=a['chart']['result'][0]
    meta=data['meta']
    zone=ZoneInfo(meta['exchangeTimezoneName'])
    date=lambda t: datetime.fromtimestamp(t,zone).date().isoformat()
    q=data['indicators']['quote'][0]
    adj=data['indicators']['adjclose'][0]['adjclose']
    rows={}
    for i,t in enumerate(data['timestamp']):
        day=date(t)
        if day>'2026-11-27': continue
        assert day not in rows
        rows[day]=[q[x][i] for x in ('open','close','high','low','volume')]+[adj[i]]
    events={kind:[[date(v['date']),v.get('amount',v.get('splitRatio'))] for v in group.values()
                  if date(v['date'])<='2026-11-27'] for kind,group in data.get('events',{}).items()}
    assert meta['symbol']==k and len(rows)>500
    save(k,url=url,source_sha=checksum,unit=meta['currency'],zone=str(zone),events=events,rows=rows)
    print(k,len(rows),min(rows),max(rows),meta['currency'],{k:len(v) for k,v in events.items()},flush=True)

def china(k,n):
    rows={}
    info=[]
    for fq in (0,1):
        url=f'https://push2his.eastmoney.com/api/qt/stock/kline/get?secid=1.{k}&fields1=f1,f2,f3&fields2=f51,f52,f53,f54,f55,f56&klt=101&fqt={fq}&beg=20040101&end=20261127&lmt=10000'
        a,checksum=get(url)
        assert a['data']['code']==k
        info.append([url,checksum])
        for line in a['data']['klines']:
            day,*q=line.split(',')
            if not fq: rows[day]=list(map(float,q))
            else: rows[day].append(float(q[1]))
        time.sleep(1.2)
    assert len(rows)>500 and all(len(v)==6 for v in rows.values())
    save(k,sources=info,unit='CNY',zone='Asia/Shanghai',events={},rows=rows)
    print(k,len(rows),min(rows),max(rows),flush=True)

def one(k):
    if (DATA/(k+'.json.gz')).exists(): return
    for n in range(3):
        try:
            (china if k.isnumeric() else yahoo)(k,n)
            return
        except Exception as ex:
            print(k,n,repr(ex)[:160],flush=True)
            time.sleep(n+1)
    raise ValueError(k)

if __name__=='__main__':
    import exchange_calendars as ec
    DATA.mkdir(exist_ok=True)
    save('calendar',version=ec.__version__,days={k:ec.get_calendar(k,start='2002-01-01',end='2026-11-27').sessions.strftime('%F').tolist() for k in INDEX})
    with ThreadPoolExecutor(3) as pool:
        list(pool.map(one,[k for k in MARKET if not k.isnumeric()]+list(INDEX.values())))
    for k in MARKET:
        if k.isnumeric(): one(k)
