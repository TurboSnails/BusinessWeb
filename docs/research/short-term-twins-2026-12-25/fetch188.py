"""L-188 Exchange-traded funds, unadjusted open/close/high/low, lots and value."""
from pathlib import Path
import gzip,hashlib,subprocess,json,os,time,sys
HERE=Path(__file__).resolve().parent
sys.path.insert(0,str(HERE.parent/'etf-adjust-audit-2026-11-30'))
from fetch_inputs import fhsp
TMP=Path(os.getenv('L188_CACHE','/tmp/etf188'))
PAIRS={'300':['510300','510330'],'500':['510500','510510'],'star':['588000','588080'],
       'gold':['518880','518800'],'nas':['513100','159941'],'sp':['513500','159612'],
       'nikkei':['513520','513000'],'hktech':['513180','513130']}
END='20261127'
def request(url,code):
    file=TMP/code
    if not file.exists():
        time.sleep(.9)
        b=subprocess.check_output(['curl','--compressed','-fsSL','--retry','2','--max-time','25','-A','Mozilla/5.0',url])
        assert json.loads(b)
        file.write_bytes(b)
    b=file.read_bytes()
    return json.loads(b),dict(url=url,sha256=hashlib.sha256(b).hexdigest())
def run():
    TMP.mkdir(exist_ok=True)
    data={}
    for pair in PAIRS.values():
        for c in pair:
            sec=('0.' if c[0]=='1' else '1.')+c
            url=('https://push2his.eastmoney.com/api/qt/stock/kline/get?secid='+sec+
                 '&fields1=f1,f2,f3,f4,f5,f6&fields2=f51,f52,f53,f54,f55,f56,f57,f58,f59,f60,f61&klt=101&fqt=0&beg=20120101&end='+END+'&lmt=10000')
            z,meta=request(url,c+'.json')
            p=z['data']
            assert p['code']==c
            rows=[s.split(',')[:7] for s in p['klines']]
            file=TMP/(c+'-actions')
            if not file.exists():
                time.sleep(.6)
                file.write_text(json.dumps(fhsp(c)))
            link,a=json.loads(file.read_text())
            print(c,p['name'],len(rows),rows[0][0],rows[-1][0],len(a['dividends']),a['splits'],flush=True)
            data[c]=dict(meta=meta,name=p['name'],rows=rows,actions=a,link=link)
    (HERE/'prices.json.gz').write_bytes(gzip.compress(json.dumps(data,ensure_ascii=False,separators=(',',':')).encode(),mtime=0))
if __name__=='__main__':run()
