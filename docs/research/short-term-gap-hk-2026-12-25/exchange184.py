"""Official results announcement index. Same categories as scripts/lib/hkex-results.mjs."""
import gzip, json, hashlib, time, subprocess, re, os
from pathlib import Path
from urllib.parse import urlencode
from datetime import datetime
HERE=Path(__file__).resolve().parent
CACHE=Path(os.getenv('L184_CACHE','/tmp/L184exchange'))
CACHE.mkdir(exist_ok=True)
FAMILIES={'annual':'13300','interim':'13400','quarter':'13600'}
SITE='https://www1.hkexnews.hk/search/titleSearchServlet.do'

def fetch(url):
    f=CACHE/hashlib.sha256(url.encode()).hexdigest()
    if f.exists():return f.read_bytes()
    for i in range(4):
        time.sleep(.7+2*i)
        try:
            data=subprocess.check_output(['curl','--compressed','-fsSL','--max-time','45','-A','Mozilla/5.0',url])
            assert 'recordCnt' in json.loads(data)
            f.write_bytes(data)
            return data
        except Exception:
            if i==3:raise

def get(year,family):
    lo=str(year)+'0101'
    hi=min(str(year)+'1231','20230815')
    params=dict(sortDir=0,sortByOptions='DateTime',category=0,market='SEHK',stockId=-1,documentType=-1,
                fromDate=lo,toDate=hi,title='',searchType=1,t1code=10000,t2Gcode=3,
                t2code=FAMILIES[family],rowRange=5000,lang='E')
    url=SITE+'?'+urlencode(params)
    raw=fetch(url)
    obj=json.loads(raw)
    rows=json.loads(obj['result']) or []
    assert not obj['hasNextRow'] and len(rows)==int(obj['recordCnt'])
    assert len(rows)==len(set(x['NEWS_ID'] for x in rows))
    data=[]
    for r in rows:
        stamp=datetime.strptime(r['DATE_TIME'],'%d/%m/%Y %H:%M')
        assert lo<=stamp.strftime('%Y%m%d')<=hi
        data.append([stamp.isoformat(' ',timespec='minutes'),re.findall(r'\d{5}',r['STOCK_CODE']),
                    r['NEWS_ID'],r['FILE_LINK'],r['TITLE']])
    print(year,family,len(rows),flush=True)
    return dict(url=url,sha=hashlib.sha256(raw).hexdigest(),family=family,rows=data)

def main():
    chunks=[get(y,f) for y in range(2010,2024) for f in FAMILIES]
    (HERE/'hkex.json.gz').write_bytes(gzip.compress(json.dumps(chunks,ensure_ascii=False,separators=(',',':')).encode(),mtime=0))
if __name__=='__main__':main()
