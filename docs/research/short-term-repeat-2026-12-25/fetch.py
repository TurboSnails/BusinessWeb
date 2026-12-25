"""Capture aggregate Japanese fund history. Keep trading observations through 2026-11-27."""
import csv
import gzip
from pathlib import Path
import io
import hashlib
import time
import datetime as dt
from zoneinfo import ZoneInfo
import json
from urllib.request import Request,urlopen
from concurrent.futures import ThreadPoolExecutor

HERE=Path(__file__).resolve().parent
OUT=HERE/'jp'
TICKERS=['1306','1321']
SECTORS=[str(i) for i in range(1617,1634)]


def download(url):
    with urlopen(Request(url,headers={'User-Agent':'Mozilla/5.0'}),timeout=40) as f:
        return f.read()


def nav(raw,k):
    rows=list(csv.reader(io.StringIO(raw.decode('cp932'))))
    assert rows[0][0]==k and rows[4][0]=='Date' and 'Dividend-included' in rows[4][6]
    x={}
    for r in rows[5:]:
        if not r or not r[0].isnumeric() or r[0]<'20080101' or r[0]>'20261127':
            continue
        day=dt.datetime.strptime(r[0],'%Y%m%d').date().isoformat()
        assert day not in x and float(r[6])>0
        x[day]=float(r[6])
    return x


def quotes(raw,k):
    data=json.loads(raw)['chart']['result'][0]
    assert data['meta']['symbol']==k+'.T'
    q=data['indicators']['quote'][0]
    adj=data['indicators']['adjclose'][0]['adjclose']
    x={}
    for i,t in enumerate(data['timestamp']):
        d=dt.datetime.fromtimestamp(t,ZoneInfo('Asia/Tokyo')).date().isoformat()
        if '2008-01-01'<=d<='2026-11-27':
            assert d not in x
            x[d]=[q[c][i] for c in ('open','close','high','low','volume')]+[adj[i]]
    return x


def one(key):
    k,kind=key
    path=OUT/f'{k}_{kind}.json.gz'
    if path.exists():
        return
    for n in range(3):
        host=['query2','query1','query2'][n]
        url=(f'https://www.nomura-am.co.jp/fund/etf/history/ETF_{k}.csv' if kind=='nav' else
             f'https://{host}.finance.yahoo.com/v8/finance/chart/{k}.T?period1=1199059200&period2=1796083200&interval=1d&events=div%2Csplit')
        try:
            raw=download(url)
            x=(nav if kind=='nav' else quotes)(raw,k)
            assert len(x)>3000
            payload=dict(url=url,raw_sha256=hashlib.sha256(raw).hexdigest(),rows=x)
            path.write_bytes(gzip.compress(json.dumps(payload,separators=(',',':')).encode(),mtime=0))
            print(k,kind,len(x),min(x),max(x),flush=True)
            return
        except Exception as e:
            print(k,kind,n,type(e).__name__,str(e)[:120],flush=True)
            time.sleep(2+n)
    raise ValueError(key)


if __name__=='__main__':
    OUT.mkdir(exist_ok=True)
    with ThreadPoolExecutor(3) as pool:
        list(pool.map(one,[(k,'quotes') for k in TICKERS]+[(k,'nav') for k in TICKERS+SECTORS]))
