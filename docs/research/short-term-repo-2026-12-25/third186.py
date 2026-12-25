"""Tencent year windows, Jan 2017 through Dec 24, 2026."""
from download186 import *

def run():
    results={}
    for key,code in CODES.items():
        rows={}
        info=[]
        for y in range(2017,2027):
            lo=max(f'{y}-01-01',FROM)
            hi=min(f'{y}-12-31',END)
            url=f'https://web.ifzq.gtimg.cn/appstock/app/fqkline/get?param={code},day,{lo},{hi},640,'
            r,meta=load(url)
            data=r['data'][code]['day']
            assert data
            for v in data:
                if lo<=v[0]<=hi:
                    assert v[0] not in rows
                    rows[v[0]]=v[:6]
            info.append(meta)
            print(key,y,len(rows),flush=True)
        results[key]=dict(info=info,rows=list(rows.values()))
    (HERE/'third.json.gz').write_bytes(gzip.compress(json.dumps(results,separators=(',',':')).encode(),mtime=0))
if __name__=='__main__':run()
