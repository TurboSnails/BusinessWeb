"""Two public histories. Non-equity repo quotes, percent per year."""
import csv, json, hashlib, gzip, subprocess, time, os
from pathlib import Path
HERE=Path(__file__).resolve().parent
CACHE=Path(os.getenv('L186_CACHE','/tmp/r186'))
CACHE.mkdir(exist_ok=True)
FROM='2017-05-22'
END='2026-12-24'
CODES={'H1':'sh204001','H7':'sh204007','S1':'sz131810','S7':'sz131801'}
def load(url):
    file=CACHE/hashlib.sha256(url.encode()).hexdigest()
    if not file.exists():
        time.sleep(1.15)
        data=subprocess.check_output(['curl','--compressed','-A','Mozilla/5.0','-fsSL','--max-time','30','--retry','2',url])
        assert json.loads(data)
        file.write_bytes(data)
    data=file.read_bytes()
    return json.loads(data),dict(url=url,sha=hashlib.sha256(data).hexdigest())
def em(code):
    market=1 if code.startswith('sh') else 0
    base='https://push2his.eastmoney.com/api/qt/stock/kline/get'
    r,info=load(f'{base}?secid={market}.{code[2:]}&fields1=f1,f2,f3,f4,f5,f6&fields2=f51,f52,f53,f54,f55,f56,f57,f58,f59,f60,f61&klt=101&fqt=0&beg=20170522&end=20261224')
    a=r['data']
    assert a['code']==code[2:] and a['market']==market
    return [r.split(',')[:6] for r in a['klines']],info | dict(name=a['name'])
def sina(code):
    r,info=load('https://money.finance.sina.com.cn/quotes_service/api/json_v2.php/CN_MarketData.getKLineData?symbol='+code+'&scale=240&ma=no&datalen=3000')
    return [[x[k] for k in ('day','open','close','high','low','volume')] for x in r if FROM<=x['day']<=END],info
def main():
    bundle={}
    for f in [em,sina]:
        for name,code in CODES.items():
            a,info=f(code)
            assert all(FROM<=v[0]<=END for v in a)
            assert len({r[0] for r in a})==len(a)
            print(f.__name__,name,info.get('name'),len(a),a[0][:3],a[-1][:3],flush=True)
            bundle[f.__name__+'_'+name]=dict(info=info,rows=a)
    (HERE/'rates.json.gz').write_bytes(gzip.compress(json.dumps(bundle,ensure_ascii=False,separators=(',',':')).encode(),mtime=0))
if __name__=='__main__':main()
