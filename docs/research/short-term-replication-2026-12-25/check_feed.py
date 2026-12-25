"""Second source for 159915 raw quotes on both temporal extensions."""
import urllib.request
from pathlib import Path
import json
import gzip
import time

HERE=Path(__file__).resolve().parent


def fetch():
    quotes={}
    urls=[]
    for start,end in [('2011-12-09','2013-03-29'),('2023-08-23','2025-12-31'),('2026-01-01','2026-11-27')]:
        url=f'https://web.ifzq.gtimg.cn/appstock/app/fqkline/get?param=sz159915,day,{start},{end},1000,'
        urls.append(url)
        request=urllib.request.Request(url,headers={'User-Agent':'Mozilla/5.0','Referer':'https://gu.qq.com/'})
        with urllib.request.urlopen(request,timeout=30) as f:
            data=json.load(f)['data']['sz159915']['day']
        for d,o,c,*_ in data:
            assert start<=d<=end and d not in quotes and min(float(o),float(c))>0
            quotes[d]=[float(o),float(c)]
        print(start,end,len(data),flush=True)
        time.sleep(1)
    assert len(quotes)>1000
    (HERE/'tencent.json.gz').write_bytes(gzip.compress(json.dumps(dict(quotes=quotes,urls=urls)).encode(),mtime=0))


if __name__=='__main__':
    fetch()
