"""Freeze only public Treasury auction facts and ETF prices for the audit."""
from pathlib import Path
import hashlib
import json
import gzip
from datetime import datetime
from zoneinfo import ZoneInfo
from urllib.request import urlopen,Request
from urllib.parse import urlencode
import time
import sys
ROOT=Path(__file__).resolve().parent
BOND=ROOT.parent/'short-term-bond-end-2026-12-25'
sys.path.insert(0,str(BOND))
from distributions import parse
from capture import load
END='2026-11-27'
FUNDS=['SHY','IEI','IEF','TLT']

def fetch(url):
    for i in range(3):
        try:
            raw=urlopen(Request(url,headers={'User-Agent':'Mozilla/5.0'}),timeout=30).read()
            return raw,dict(url=url,sha256=hashlib.sha256(raw).hexdigest())
        except Exception:
            if i==2: raise
            time.sleep(i+2)

def save(name,row):
    target=ROOT/(name+'.json.gz')
    target.write_bytes(gzip.compress(json.dumps(row,separators=(',',':'),allow_nan=False).encode(),mtime=0))

def read(name):
    return json.load(gzip.open(ROOT/(name+'.json.gz')))

def auctions():
    fields='cusip,security_type,security_term,auction_date,announcemt_date,issue_date,original_security_term,closing_time_comp,offering_amt,primary_dealer_accepted,reopening,floating_rate,inflation_index_security,pdf_filenm_announcemt,pdf_filenm_comp_results'
    params={'fields':fields,'filter':'auction_date:gte:2002-01-01,auction_date:lte:2026-11-27,security_type:in:(Note,Bond)','page[size]':'10000','sort':'auction_date,cusip'}
    url='https://api.fiscaldata.treasury.gov/services/api/fiscal_service/v1/accounting/od/auctions_query?'+urlencode(params)
    raw,src=fetch(url)
    a=json.loads(raw)
    assert a['meta']['total-count']==len(a['data']) and len(a['data'])>1500
    save('auctions',dict(src,rows=a['data']))
    print('auctions',len(a['data']),a['data'][-1],flush=True)

def get_price(k,hourly):
    from_ts=1735689600 if hourly else 1009843200
    interval='60m' if hourly else '1d'
    url=f'https://query1.finance.yahoo.com/v8/finance/chart/{k}?period1={from_ts}&period2=1796083200&interval={interval}&events=div%2Csplit'
    raw,src=fetch(url)
    a=json.loads(raw)['chart']['result'][0]
    assert a['meta']['symbol']==k and a['meta']['currency']=='USD' and not a.get('events',{}).get('splits')
    q=a['indicators']['quote'][0]
    rows={}
    for i,ts in enumerate(a['timestamp']):
        stamp=datetime.fromtimestamp(ts,ZoneInfo('America/New_York')).strftime('%F %H:%M')
        if stamp[:10]>END: continue
        key=stamp if hourly else stamp[:10]
        assert key not in rows
        rows[key]=[q[z][i] for z in ('open','close','high','low','volume')]
    if not hourly:
        raw,ref=fetch('https://www.ishares.com/us/products/239455/ishares-37-year-treasury-bond-etf')
        assert b'3-7 Year Treasury Bond ETF' in raw
        src.update(ishares=ref,div=parse(k,raw))
    save(k+('_hour' if hourly else ''),dict(src,rows=rows))
    print(k,len(rows),min(rows),max(rows),flush=True)

if __name__=='__main__':
    if not (ROOT/'auctions.json.gz').exists(): auctions()
    if not (ROOT/'IEI.json.gz').exists(): get_price('IEI',False)
    for k in FUNDS:
        if not (ROOT/(k+'_hour.json.gz')).exists(): get_price(k,True)
