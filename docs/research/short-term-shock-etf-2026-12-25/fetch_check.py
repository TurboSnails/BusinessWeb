"""Snapshot of 159915 raw open and close for independent price validation."""
import json
import gzip
import time
from pathlib import Path
from urllib.request import Request,urlopen

def fetch():
    rows={}
    urls=[]
    for year in range(2013,2024,3):
        end=min(f'{year+2}-12-31','2023-09-28')
        url=f'https://web.ifzq.gtimg.cn/appstock/app/fqkline/get?param=sz159915,day,{year}-01-01,{end},1000,'
        urls.append(url)
        req=Request(url,headers={'User-Agent':'Mozilla/5.0','Referer':'https://gu.qq.com/'})
        with urlopen(req,timeout=20) as f:
            quotes=json.load(f)['data']['sz159915']['day']
        print(url,len(quotes),quotes[0][:3],quotes[-1][:3],flush=True)
        for d,o,c,*_ in quotes:
            assert d not in rows and f'{year}-01-01'<=d<=end
            rows[d]=[float(o),float(c)]
        time.sleep(1)
    assert len(rows)>2400
    path=Path(__file__).with_name('tencent.json.gz')
    path.write_bytes(gzip.compress(json.dumps(dict(urls=urls,rows=rows)).encode(),mtime=0))

if __name__=='__main__':
    fetch()
