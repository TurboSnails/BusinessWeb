"""Public unadjusted prices for independent quote checks."""
from fetch188 import HERE,TMP,request,gzip,json,PAIRS
def run():
    TMP.mkdir(exist_ok=True)
    bundle={}
    for key,pair in PAIRS.items():
        for code in pair:
            start={'300':2013,'500':2013,'star':2020,'gold':2013,'nas':2015,'sp':2022,'nikkei':2019,'hktech':2021}[key]
            symbol=('sz' if code[0]=='1' else 'sh')+code
            q={};meta=[]
            for y in range(start,2027,2):
                end=min(f'{y+1}-12-31','2026-11-27')
                url=f'https://web.ifzq.gtimg.cn/appstock/app/fqkline/get?param={symbol},day,{y}-01-01,{end},640,'
                z,v=request(url,f'qq-{code}-{y}')
                meta.append(v)
                for d,o,c,*_ in z['data'][symbol]['day']:
                    assert d not in q and f'{y}-01-01'<=d<=end
                    q[d]=[o,c]
            bundle[code]=dict(meta=meta,rows=q)
            print(code,len(q),flush=True)
    (HERE/'mirror.json.gz').write_bytes(gzip.compress(json.dumps(bundle,separators=(',',':')).encode(),mtime=0))
if __name__=='__main__':run()
