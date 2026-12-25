"""L-187. Public TWSE monthly fund quotes. Keep requests serial and cached."""
from pathlib import Path
import time, subprocess, json, gzip, hashlib, os
HOME=Path(__file__).resolve().parent
TMP=Path(os.environ.get('CNY187_CACHE','/tmp/cny187'))
URL='https://www.twse.com.tw/exchangeReport/STOCK_DAY?response=json&date={}01&stockNo={}'
def fetch():
    TMP.mkdir(exist_ok=True)
    data={}
    for m in (1,2,3):
        for y in range(2010,2027):
            ym=f'{y}{m:02d}'
            for code in ('0050','0051'):
                url=URL.format(ym,code)
                f=TMP/(ym+'-'+code+'.json')
                if not f.exists():
                    time.sleep(3.5)
                    raw=subprocess.check_output(['curl','-fsSL','--compressed','--max-time','30','--retry','2',url])
                    z=json.loads(raw)
                    assert z['stat']=='OK' and z['date'][:6]==ym and code in z['title'],z.get('stat')
                    f.write_bytes(raw)
                raw=f.read_bytes()
                z=json.loads(raw)
                assert z['stat']=='OK' and z['date'][:6]==ym and code in z['title']
                data[ym+'-'+code]=dict(url=url,sha256=hashlib.sha256(raw).hexdigest(),fields=z['fields'],rows=z['data'])
                print(ym,code,len(z['data']),flush=True)
    (HOME/'twse.json.gz').write_bytes(gzip.compress(json.dumps(data,ensure_ascii=False,separators=(',',':')).encode(),mtime=0))
if __name__=='__main__':fetch()
