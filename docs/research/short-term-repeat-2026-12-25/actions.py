"""Capture fund cash distributions and official NAV scale for the two JP ETFs."""
import json,gzip,io,csv,hashlib
from fetch import OUT,TICKERS,download
from datetime import datetime
from zoneinfo import ZoneInfo

def capture(k):
    f=OUT/f'{k}_actions.json.gz'
    if f.exists():
        return
    nav=json.load(gzip.open(OUT/f'{k}_nav.json.gz'))
    data=download(nav['url'])
    assert hashlib.sha256(data).hexdigest()==nav['raw_sha256']
    records=list(csv.reader(io.StringIO(data.decode('cp932'))))[5:]
    rows={datetime.strptime(r[0],'%Y%m%d').date().isoformat():[float(r[3]),float(r[4])] for r in records
          if r and '20080101'<=r[0]<='20261127' and r[0].isdigit()}
    q=json.load(gzip.open(OUT/f'{k}_quotes.json.gz'))
    raw=json.loads(download(q['url']))['chart']['result'][0]
    events={name:{datetime.fromtimestamp(x['date'],ZoneInfo('Asia/Tokyo')).date().isoformat():x
                  for x in values.values()} for name,values in raw['events'].items()}
    f.write_bytes(gzip.compress(json.dumps(dict(nav=rows,events=events)).encode(),mtime=0))
    print(k,[(d,c) for d,(v,c) in rows.items() if c>0],events.get('splits'))
    print([(d,v['amount']) for d,v in events['dividends'].items()])

if __name__=='__main__':
    for k in TICKERS:
        capture(k)
